import * as NodeCrypto from "@effect/platform-node/NodeCrypto";
import * as NodeServices from "@effect/platform-node/NodeServices";
import { DATABASE_COMPACTION_RECOMMENDED_BYTES } from "@thesubject/contracts";
import * as HostProcess from "@thesubject/shared/HostProcess";
import * as NodeSqliteClient from "@thesubject/shared/nodeSqliteClient";
import { assert, describe, it } from "@effect/vitest";
import * as Effect from "effect/Effect";
import * as FileSystem from "effect/FileSystem";
import * as Layer from "effect/Layer";
import * as Path from "effect/Path";
import * as SqlClient from "effect/sql/SqlClient";

import * as ServerConfig from "../config.ts";
import * as SqlitePersistence from "../persistence/Sqlite.ts";
import * as AuditSinkService from "../policy/AuditSinkService.ts";
import * as ProcessRunner from "../processRunner.ts";
import { acquireServerOwnership } from "../serverOwnership.ts";
import {
  makePersistedServerRuntimeState,
  persistServerRuntimeState,
} from "../serverRuntimeState.ts";
import * as DoctorChecks from "./DoctorChecks.ts";

const layerBase = Layer.mergeAll(NodeServices.layer, NodeCrypto.layer);
const layerOwnership = Layer.mergeAll(
  ProcessRunner.layer,
  Layer.succeed(HostProcess.Environment, {}),
).pipe(Layer.provideMerge(layerBase));

const createFixtureDb = (dbPath: string) =>
  SqlClient.SqlClient.pipe(
    Effect.flatMap((sql) => sql`CREATE TABLE IF NOT EXISTS fixture (id INTEGER PRIMARY KEY)`),
    Effect.provide(NodeSqliteClient.layer({ filename: dbPath })),
  );

describe("DoctorChecks", () => {
  it.live("completes dry-run checks cleanly under 3000ms without mutating files", () =>
    Effect.gen(function* () {
      const fs = yield* FileSystem.FileSystem;
      const path = yield* Path.Path;
      const stateDir = yield* fs.makeTempDirectoryScoped({ prefix: "thesubject-doctor-checks-" });
      const dbPath = path.join(stateDir, "statev2.sqlite");
      const serverRuntimeStatePath = path.join(stateDir, "server-runtime.json");
      const userRepoFile = path.join(stateDir, "repo-source.ts");
      yield* createFixtureDb(dbPath);
      yield* fs.writeFileString(userRepoFile, "export const untouched = true;\n");

      const report = yield* DoctorChecks.runGuidedDoctorChecks({
        stateDir,
        dbPath,
        serverRuntimeStatePath,
        heal: true,
        dryRun: true,
      });

      assert.isBelow(report.totalElapsedMs, 3000);
      assert.strictEqual(report.findings.length, 3);
      assert.isTrue(report.findings.every((finding) => finding.severity === "ok"));
      assert.isTrue(report.findings.every((finding) => !finding.healed));
      assert.strictEqual(
        yield* fs.readFileString(userRepoFile),
        "export const untouched = true;\n",
      );
    }).pipe(Effect.provide(layerBase)),
  );

  it.effect("reports missing state directory/database and database health thresholds", () =>
    Effect.gen(function* () {
      const fs = yield* FileSystem.FileSystem;
      const path = yield* Path.Path;
      const root = yield* fs.makeTempDirectoryScoped({ prefix: "thesubject-doctor-db-" });
      const missingDir = path.join(root, "missing");

      const missingReport = yield* DoctorChecks.runGuidedDoctorChecks({
        stateDir: missingDir,
        dbPath: path.join(missingDir, "statev2.sqlite"),
        serverRuntimeStatePath: path.join(missingDir, "server-runtime.json"),
        heal: false,
        dryRun: true,
      });
      const missingDbFinding = missingReport.findings.find((f) => f.id === "state-database");
      assert.strictEqual(missingDbFinding?.severity, "error");
      assert.isFalse(missingDbFinding?.healable);

      const stateDir = path.join(root, "userdata");
      const dbPath = path.join(stateDir, "statev2.sqlite");
      yield* fs.makeDirectory(stateDir, { recursive: true });
      yield* createFixtureDb(dbPath);
      yield* fs.writeFileString(`${dbPath}-shm`, "orphan-shm");

      const shmReport = yield* DoctorChecks.runGuidedDoctorChecks({
        stateDir,
        dbPath,
        serverRuntimeStatePath: path.join(stateDir, "server-runtime.json"),
        heal: false,
        dryRun: true,
      });
      const shmFinding = shmReport.findings.find((f) => f.id === "state-database");
      assert.strictEqual(shmFinding?.severity, "warn");
      assert.include(shmFinding?.summary ?? "", "SHM");

      const thresholdReport = yield* DoctorChecks.runGuidedDoctorChecks({
        stateDir,
        dbPath,
        serverRuntimeStatePath: path.join(stateDir, "server-runtime.json"),
        heal: false,
        dryRun: true,
        databaseStatus: {
          databaseBytes: DATABASE_COMPACTION_RECOMMENDED_BYTES * 2,
          reclaimableBytes: DATABASE_COMPACTION_RECOMMENDED_BYTES,
          incrementalVacuumEnabled: false,
        },
      });
      const thresholdFinding = thresholdReport.findings.find((f) => f.id === "state-database");
      assert.strictEqual(thresholdFinding?.severity, "warn");
      assert.isTrue(thresholdFinding?.healable);
    }).pipe(Effect.provide(layerBase)),
  );

  it.effect(
    "heals confirmed dead-PID runtime lock only outside dry-run and never removes live PIDs",
    () =>
      Effect.gen(function* () {
        const fs = yield* FileSystem.FileSystem;
        const path = yield* Path.Path;
        const stateDir = yield* fs.makeTempDirectoryScoped({ prefix: "thesubject-doctor-pid-" });
        const dbPath = path.join(stateDir, "statev2.sqlite");
        const serverRuntimeStatePath = path.join(stateDir, "server-runtime.json");
        const userFile = path.join(stateDir, "notes.txt");
        yield* createFixtureDb(dbPath);
        yield* fs.writeFileString(userFile, "keep me");

        const deadState = {
          ...(yield* makePersistedServerRuntimeState({
            config: { host: "127.0.0.1", devUrl: undefined },
            port: 3773,
          })),
          pid: 424_242,
        };
        yield* persistServerRuntimeState({ path: serverRuntimeStatePath, state: deadState });

        const dryRunReport = yield* DoctorChecks.runGuidedDoctorChecks({
          stateDir,
          dbPath,
          serverRuntimeStatePath,
          heal: true,
          dryRun: true,
          isProcessAlive: () => false,
        });
        const dryPid = dryRunReport.findings.find((f) => f.id === "runtime-pid-lock");
        assert.strictEqual(dryPid?.severity, "warn");
        assert.isTrue(dryPid?.healable);
        assert.isFalse(dryPid?.healed);
        assert.isTrue(yield* fs.exists(serverRuntimeStatePath));

        const healReport = yield* DoctorChecks.runGuidedDoctorChecks({
          stateDir,
          dbPath,
          serverRuntimeStatePath,
          heal: true,
          dryRun: false,
          isProcessAlive: () => false,
        });
        const healedPid = healReport.findings.find((f) => f.id === "runtime-pid-lock");
        assert.strictEqual(healedPid?.severity, "ok");
        assert.isTrue(healedPid?.healable);
        assert.isTrue(healedPid?.healed);
        assert.isFalse(yield* fs.exists(serverRuntimeStatePath));
        assert.strictEqual(yield* fs.readFileString(userFile), "keep me");

        // Live PID (even without SQLite lock) must never be cleared.
        const liveState = yield* makePersistedServerRuntimeState({
          config: { host: "127.0.0.1", devUrl: undefined },
          port: 3773,
        });
        yield* persistServerRuntimeState({ path: serverRuntimeStatePath, state: liveState });
        const liveReport = yield* DoctorChecks.runGuidedDoctorChecks({
          stateDir,
          dbPath,
          serverRuntimeStatePath,
          heal: true,
          dryRun: false,
        });
        const livePidFinding = liveReport.findings.find((f) => f.id === "runtime-pid-lock");
        assert.isFalse(livePidFinding?.healable);
        assert.isFalse(livePidFinding?.healed);
        assert.isTrue(yield* fs.exists(serverRuntimeStatePath));

        // Live server holding ownership lock must stay intact and report ok.
        yield* fs.remove(serverRuntimeStatePath, { force: true });
        yield* Effect.scoped(
          Effect.gen(function* () {
            const owner = yield* acquireServerOwnership(serverRuntimeStatePath);
            yield* owner.publish(liveState);
            const ownedReport = yield* DoctorChecks.runGuidedDoctorChecks({
              stateDir,
              dbPath,
              serverRuntimeStatePath,
              heal: true,
              dryRun: false,
            });
            const ownedFinding = ownedReport.findings.find((f) => f.id === "runtime-pid-lock");
            assert.strictEqual(ownedFinding?.severity, "ok");
            assert.isFalse(ownedFinding?.healable);
            assert.isFalse(ownedFinding?.healed);
            assert.isTrue(yield* fs.exists(serverRuntimeStatePath));
          }),
        );

        // Malformed runtime metadata cannot confirm dead PID, so --heal leaves it alone.
        yield* fs.writeFileString(serverRuntimeStatePath, "{not-valid-json");
        const malformedReport = yield* DoctorChecks.runGuidedDoctorChecks({
          stateDir,
          dbPath,
          serverRuntimeStatePath,
          heal: true,
          dryRun: false,
        });
        const malformedFinding = malformedReport.findings.find((f) => f.id === "runtime-pid-lock");
        assert.strictEqual(malformedFinding?.severity, "warn");
        assert.isFalse(malformedFinding?.healable);
        assert.isFalse(malformedFinding?.healed);
        assert.isTrue(yield* fs.exists(serverRuntimeStatePath));
      }).pipe(Effect.provide(layerOwnership)),
  );

  it.effect(
    "verifies externalized audit JSONL continuity and detects tampering non-destructively",
    () =>
      Effect.gen(function* () {
        const fs = yield* FileSystem.FileSystem;
        const path = yield* Path.Path;
        const tempDir = yield* fs.makeTempDirectoryScoped({ prefix: "thesubject-doctor-audit-" });
        const auditLayer = AuditSinkService.layer.pipe(
          Layer.provideMerge(
            Layer.mergeAll(
              ServerConfig.layerTest(tempDir, tempDir),
              SqlitePersistence.layerMemory,
            ).pipe(Layer.provideMerge(layerBase)),
          ),
        );

        const { stateDir, dbPath, serverRuntimeStatePath } = yield* Effect.gen(function* () {
          const config = yield* ServerConfig.ServerConfig;
          const audit = yield* AuditSinkService.AuditSinkService;
          yield* audit.append({
            actorId: "agent-1",
            threadId: "thread-1",
            toolKind: "shell",
            decision: "allow",
            riskTier: "low",
            target: "git status",
          });
          yield* audit.append({
            actorId: "agent-1",
            threadId: "thread-1",
            toolKind: "fs_write",
            decision: "allow",
            riskTier: "medium",
            target: "src/app.ts",
          });
          return config;
        }).pipe(Effect.provide(auditLayer));

        yield* createFixtureDb(dbPath);
        const validReport = yield* DoctorChecks.runGuidedDoctorChecks({
          stateDir,
          dbPath,
          serverRuntimeStatePath,
          heal: false,
          dryRun: true,
        });
        const validAudit = validReport.findings.find((f) => f.id === "audit-ledger");
        assert.strictEqual(validAudit?.severity, "ok");
        assert.include(validAudit?.summary ?? "", "2 entries");

        const auditDir = path.join(stateDir, "audit");
        const files = yield* fs.readDirectory(auditDir);
        const segPath = path.join(auditDir, files[0]!);
        const original = yield* fs.readFileString(segPath);
        yield* fs.writeFileString(segPath, original.replace("src/app.ts", "src/tampered.ts"));

        const tamperedReport = yield* DoctorChecks.runGuidedDoctorChecks({
          stateDir,
          dbPath,
          serverRuntimeStatePath,
          heal: true,
          dryRun: false,
        });
        const tamperedAudit = tamperedReport.findings.find((f) => f.id === "audit-ledger");
        assert.strictEqual(tamperedAudit?.severity, "error");
        assert.isFalse(tamperedAudit?.healable);
        assert.isFalse(tamperedAudit?.healed);
        assert.include(tamperedAudit?.summary ?? "", "checksum mismatch");
        assert.isTrue(yield* fs.exists(segPath));
      }).pipe(Effect.provide(layerBase)),
  );
});
