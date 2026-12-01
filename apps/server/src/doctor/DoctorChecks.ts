import { AuditChainEntry, DATABASE_COMPACTION_RECOMMENDED_BYTES } from "@thesubject/contracts";
import * as NodeSqliteClient from "@thesubject/shared/nodeSqliteClient";
import * as Clock from "effect/Clock";
import * as Digest from "effect/crypto/Digest";
import * as Effect from "effect/Effect";
import * as Hex from "effect/encoding/Hex";
import * as FileSystem from "effect/FileSystem";
import * as Option from "effect/Option";
import * as Path from "effect/Path";
import * as Result from "effect/Result";
import * as Schema from "effect/Schema";
import * as SqlClient from "effect/sql/SqlClient";

import { isServerOwnershipHeld } from "../serverOwnership.ts";
import { isProcessAlive, PersistedServerRuntimeState } from "../serverRuntimeState.ts";

const WAL_WARN_BYTES = 64 * 1024 * 1024;
const GENESIS_PREV_HASH = "0".repeat(64);
const textEncoder = new TextEncoder();

export type DoctorCheckSeverity = "ok" | "warn" | "error";

export type DoctorCheckId = "state-database" | "runtime-pid-lock" | "audit-ledger";

export interface DoctorCheckFinding {
  readonly id: DoctorCheckId;
  readonly severity: DoctorCheckSeverity;
  readonly summary: string;
  readonly healable: boolean;
  readonly healed: boolean;
  readonly elapsedMs: number;
}

export interface GuidedDoctorCheckInput {
  readonly stateDir?: string | undefined;
  readonly dbPath: string;
  readonly serverRuntimeStatePath: string;
  readonly auditDir?: string | undefined;
  readonly auditFilePath?: string | undefined;
  readonly heal: boolean;
  readonly dryRun: boolean;
  readonly databaseStatus?:
    | {
        readonly databaseBytes: number;
        readonly reclaimableBytes: number;
        readonly incrementalVacuumEnabled: boolean;
      }
    | undefined;
  readonly isProcessAlive?: ((pid: number) => boolean) | undefined;
}

export interface GuidedDoctorCheckReport {
  readonly findings: ReadonlyArray<DoctorCheckFinding>;
  readonly totalElapsedMs: number;
}

const AuditEntryBodySchema = Schema.Struct({
  seq: AuditChainEntry.fields.seq,
  timestampIso: AuditChainEntry.fields.timestampIso,
  actorId: AuditChainEntry.fields.actorId,
  threadId: AuditChainEntry.fields.threadId,
  toolKind: AuditChainEntry.fields.toolKind,
  decision: AuditChainEntry.fields.decision,
  riskTier: AuditChainEntry.fields.riskTier,
  redactedTarget: AuditChainEntry.fields.redactedTarget,
  prevSha256: AuditChainEntry.fields.prevSha256,
});

const encodeCanonicalAuditBody = Schema.encodeEffect(Schema.fromJsonString(AuditEntryBodySchema));
const decodeFullAuditEntry = Schema.decodeUnknownEffect(Schema.fromJsonString(AuditChainEntry));
const decodeRuntimeState = Schema.decodeUnknownEffect(
  Schema.fromJsonString(PersistedServerRuntimeState),
);

// Pick the unit after rounding, so a size just under 1 GiB reads "1.00 GiB", not "1024.0 MiB".
export const formatBytes = (bytes: number): string => {
  const mebibytes = (bytes / 1024 ** 2).toFixed(1);
  const kibibytes = Math.ceil(bytes / 1024);
  return Number(mebibytes) >= 1024
    ? `${(bytes / 1024 ** 3).toFixed(2)} GiB`
    : kibibytes >= 1024
      ? `${mebibytes} MiB`
      : `${kibibytes} KiB`;
};

const elapsedMillisSince = (startNanos: bigint) =>
  Effect.map(Clock.monotonicTimeNanos, (endNanos) => Number(endNanos - startNanos) / 1_000_000);

const statSize = (fs: FileSystem.FileSystem, filePath: string) =>
  fs.stat(filePath).pipe(
    Effect.map((info) => Number(info.size)),
    Effect.option,
  );

const readSqliteStorage = Effect.fn("DoctorChecks.readSqliteStorage")(
  function* (_databasePath: string) {
    const sql = yield* SqlClient.SqlClient;
    const pages = yield* sql<{ readonly page_count: number }>`PRAGMA page_count`;
    const free = yield* sql<{ readonly freelist_count: number }>`PRAGMA freelist_count`;
    const size = yield* sql<{ readonly page_size: number }>`PRAGMA page_size`;
    const mode = yield* sql<{ readonly auto_vacuum: number }>`PRAGMA auto_vacuum`;
    const pageSize = size[0]?.page_size ?? 0;
    return {
      databaseBytes: (pages[0]?.page_count ?? 0) * pageSize,
      reclaimableBytes: (free[0]?.freelist_count ?? 0) * pageSize,
      incrementalVacuumEnabled: mode[0]?.auto_vacuum === 2,
    };
  },
  (effect, databasePath) =>
    effect.pipe(
      Effect.provide(NodeSqliteClient.layer({ filename: databasePath, readonly: true })),
      Effect.option,
    ),
);

const checkStateDatabase = Effect.fn("DoctorChecks.checkStateDatabase")(function* (
  input: GuidedDoctorCheckInput,
) {
  const fs = yield* FileSystem.FileSystem;
  const path = yield* Path.Path;
  const startNanos = yield* Clock.monotonicTimeNanos;
  const stateDir = input.stateDir ?? path.dirname(input.dbPath);

  let status = input.databaseStatus;
  if (status === undefined) {
    const stateDirExists = yield* fs.exists(stateDir).pipe(Effect.orElseSucceed(() => false));
    if (!stateDirExists) {
      return {
        id: "state-database",
        severity: "error",
        summary: `State directory does not exist: ${stateDir}.`,
        healable: false,
        healed: false,
        elapsedMs: yield* elapsedMillisSince(startNanos),
      } satisfies DoctorCheckFinding;
    }
    const dbExists = yield* fs.exists(input.dbPath).pipe(Effect.orElseSucceed(() => false));
    if (!dbExists) {
      return {
        id: "state-database",
        severity: "error",
        summary: `SQLite database not found: ${input.dbPath}.`,
        healable: false,
        healed: false,
        elapsedMs: yield* elapsedMillisSince(startNanos),
      } satisfies DoctorCheckFinding;
    }
    const dbStat = yield* statSize(fs, input.dbPath);
    const sqliteMetrics =
      Option.isSome(dbStat) && dbStat.value > 0
        ? yield* readSqliteStorage(input.dbPath)
        : Option.none();
    if (Option.isSome(sqliteMetrics)) {
      status = sqliteMetrics.value;
    } else {
      status = {
        databaseBytes: Option.getOrElse(dbStat, () => 0),
        reclaimableBytes: 0,
        incrementalVacuumEnabled: true,
      };
    }
  }

  const [walBytes, shmBytes] = yield* Effect.all([
    statSize(fs, `${input.dbPath}-wal`),
    statSize(fs, `${input.dbPath}-shm`),
  ]);

  let severity: DoctorCheckSeverity = "ok";
  let healable = false;
  let summary = `State database healthy (${formatBytes(status.databaseBytes)}, ${formatBytes(status.reclaimableBytes)} reclaimable).`;

  if (status.reclaimableBytes >= DATABASE_COMPACTION_RECOMMENDED_BYTES) {
    severity = "warn";
    healable = true;
    summary = `Database has ${formatBytes(status.reclaimableBytes)} reclaimable space (compaction recommended).`;
  } else if (Option.isSome(walBytes) && walBytes.value >= WAL_WARN_BYTES) {
    severity = "warn";
    healable = true;
    summary = `SQLite WAL sidecar is large (${formatBytes(walBytes.value)}); checkpoint or compaction recommended.`;
  } else if (Option.isSome(shmBytes) && Option.isNone(walBytes)) {
    severity = "warn";
    healable = false;
    summary = "SQLite SHM sidecar exists without a WAL file.";
  }

  return {
    id: "state-database",
    severity,
    summary,
    healable,
    healed: false,
    elapsedMs: yield* elapsedMillisSince(startNanos),
  } satisfies DoctorCheckFinding;
});

const checkRuntimePidLock = Effect.fn("DoctorChecks.checkRuntimePidLock")(function* (
  input: GuidedDoctorCheckInput,
) {
  const fs = yield* FileSystem.FileSystem;
  const startNanos = yield* Clock.monotonicTimeNanos;
  const checkAlive = input.isProcessAlive ?? isProcessAlive;
  const lockExists = yield* fs
    .exists(input.serverRuntimeStatePath)
    .pipe(Effect.orElseSucceed(() => false));
  const ownershipHeld = isServerOwnershipHeld(input.serverRuntimeStatePath);

  if (!lockExists) {
    return {
      id: "runtime-pid-lock",
      severity: "ok",
      summary: ownershipHeld
        ? "Active server ownership lock held; no stale runtime metadata."
        : "No stale server runtime lock metadata present.",
      healable: false,
      healed: false,
      elapsedMs: yield* elapsedMillisSince(startNanos),
    } satisfies DoctorCheckFinding;
  }

  const rawResult = yield* fs.readFileString(input.serverRuntimeStatePath).pipe(Effect.result);
  if (Result.isFailure(rawResult)) {
    return {
      id: "runtime-pid-lock",
      severity: "warn",
      summary: "Could not read server runtime lock metadata; skipping auto-heal.",
      healable: false,
      healed: false,
      elapsedMs: yield* elapsedMillisSince(startNanos),
    } satisfies DoctorCheckFinding;
  }

  const trimmed = rawResult.success.trim();
  if (trimmed.length === 0) {
    return {
      id: "runtime-pid-lock",
      severity: "warn",
      summary:
        "Server runtime lock metadata is empty; skipping auto-heal without confirmed dead PID.",
      healable: false,
      healed: false,
      elapsedMs: yield* elapsedMillisSince(startNanos),
    } satisfies DoctorCheckFinding;
  }

  const decoded = yield* decodeRuntimeState(trimmed).pipe(Effect.result);
  if (Result.isFailure(decoded)) {
    return {
      id: "runtime-pid-lock",
      severity: "warn",
      summary:
        "Server runtime lock metadata is malformed; skipping auto-heal without confirmed dead PID.",
      healable: false,
      healed: false,
      elapsedMs: yield* elapsedMillisSince(startNanos),
    } satisfies DoctorCheckFinding;
  }

  const state = decoded.success;
  if (checkAlive(state.pid)) {
    return {
      id: "runtime-pid-lock",
      severity: ownershipHeld ? "ok" : "warn",
      summary: ownershipHeld
        ? `Active server runtime lock held by live PID ${state.pid} (${state.origin}).`
        : `Server runtime lock references live PID ${state.pid}; refusing to remove.`,
      healable: false,
      healed: false,
      elapsedMs: yield* elapsedMillisSince(startNanos),
    } satisfies DoctorCheckFinding;
  }

  if (ownershipHeld) {
    return {
      id: "runtime-pid-lock",
      severity: "warn",
      summary:
        "Server ownership lock is held by an active process; skipping runtime metadata cleanup.",
      healable: false,
      healed: false,
      elapsedMs: yield* elapsedMillisSince(startNanos),
    } satisfies DoctorCheckFinding;
  }

  // Only clear server-runtime.json after confirming the recorded PID is dead and no SQLite ownership lock is held; never unlink server-owner.sqlite.
  if (input.heal && !input.dryRun) {
    const removeResult = yield* fs
      .remove(input.serverRuntimeStatePath, { force: true })
      .pipe(Effect.result);
    if (Result.isFailure(removeResult)) {
      return {
        id: "runtime-pid-lock",
        severity: "error",
        summary: `Failed to clear stale server runtime lock for dead PID ${state.pid}.`,
        healable: true,
        healed: false,
        elapsedMs: yield* elapsedMillisSince(startNanos),
      } satisfies DoctorCheckFinding;
    }
    return {
      id: "runtime-pid-lock",
      severity: "ok",
      summary: `Cleared stale server runtime lock for dead PID ${state.pid}.`,
      healable: true,
      healed: true,
      elapsedMs: yield* elapsedMillisSince(startNanos),
    } satisfies DoctorCheckFinding;
  }

  return {
    id: "runtime-pid-lock",
    severity: "warn",
    summary: `Stale server runtime lock found for dead PID ${state.pid} (${input.serverRuntimeStatePath}).`,
    healable: true,
    healed: false,
    elapsedMs: yield* elapsedMillisSince(startNanos),
  } satisfies DoctorCheckFinding;
});

const verifyAuditFiles = Effect.fn("DoctorChecks.verifyAuditFiles")(function* (
  files: ReadonlyArray<string>,
) {
  const fs = yield* FileSystem.FileSystem;
  const digestService = yield* Digest.Digest;
  let expectedSeq = 1;
  let expectedPrev = GENESIS_PREV_HASH;
  let checkedCount = 0;

  for (const file of files) {
    const contentResult = yield* fs.readFileString(file).pipe(Effect.result);
    if (Result.isFailure(contentResult)) {
      return {
        severity: "error" as const,
        summary: `Could not read externalized audit ledger file ${file}.`,
      };
    }
    const lines = contentResult.success
      .split(/\r?\n/)
      .map((line) => line.trim())
      .filter((line) => line.length > 0);
    for (const line of lines) {
      const decoded = yield* decodeFullAuditEntry(line).pipe(Effect.result);
      if (Result.isFailure(decoded)) {
        return {
          severity: "error" as const,
          summary: `Audit ledger continuity error at sequence ${expectedSeq}: malformed JSONL record.`,
        };
      }
      const parsed = decoded.success;
      if (parsed.seq !== expectedSeq) {
        return {
          severity: "error" as const,
          summary: `Audit ledger continuity error: expected sequence ${expectedSeq}, found ${parsed.seq}.`,
        };
      }
      if (parsed.prevSha256 !== expectedPrev) {
        return {
          severity: "error" as const,
          summary: `Audit ledger continuity error at sequence ${parsed.seq}: broken prevSha256 link.`,
        };
      }
      const canonical = yield* encodeCanonicalAuditBody({
        seq: parsed.seq,
        timestampIso: parsed.timestampIso,
        actorId: parsed.actorId,
        threadId: parsed.threadId,
        toolKind: parsed.toolKind,
        decision: parsed.decision,
        riskTier: parsed.riskTier,
        redactedTarget: parsed.redactedTarget,
        prevSha256: parsed.prevSha256,
      }).pipe(Effect.result);
      if (Result.isFailure(canonical)) {
        return {
          severity: "error" as const,
          summary: `Audit ledger continuity error at sequence ${parsed.seq}: canonical encoding failed.`,
        };
      }
      const recomputed = yield* digestService
        .digest(Digest.sha256, textEncoder.encode(canonical.success))
        .pipe(Effect.map(Hex.encode));
      if (recomputed !== parsed.entrySha256) {
        return {
          severity: "error" as const,
          summary: `Audit ledger continuity error at sequence ${parsed.seq}: checksum mismatch.`,
        };
      }
      expectedSeq++;
      expectedPrev = parsed.entrySha256;
      checkedCount++;
    }
  }

  return {
    severity: "ok" as const,
    summary: `Audit ledger continuity verified (${checkedCount} ${checkedCount === 1 ? "entry" : "entries"} across ${files.length} ${files.length === 1 ? "file" : "files"}).`,
  };
});

const checkAuditLedger = Effect.fn("DoctorChecks.checkAuditLedger")(function* (
  input: GuidedDoctorCheckInput,
) {
  const fs = yield* FileSystem.FileSystem;
  const path = yield* Path.Path;
  const startNanos = yield* Clock.monotonicTimeNanos;
  const stateDir = input.stateDir ?? path.dirname(input.dbPath);

  let files: ReadonlyArray<string> = [];
  if (input.auditFilePath !== undefined) {
    const fileExists = yield* fs
      .exists(input.auditFilePath)
      .pipe(Effect.orElseSucceed(() => false));
    if (!fileExists) {
      return {
        id: "audit-ledger",
        severity: "ok",
        summary: `No externalized audit ledger file at ${input.auditFilePath}.`,
        healable: false,
        healed: false,
        elapsedMs: yield* elapsedMillisSince(startNanos),
      } satisfies DoctorCheckFinding;
    }
    files = [input.auditFilePath];
  } else {
    const auditDir = input.auditDir ?? path.join(stateDir, "audit");
    const dirExists = yield* fs.exists(auditDir).pipe(Effect.orElseSucceed(() => false));
    if (!dirExists) {
      return {
        id: "audit-ledger",
        severity: "ok",
        summary: "No externalized audit ledger directory present.",
        healable: false,
        healed: false,
        elapsedMs: yield* elapsedMillisSince(startNanos),
      } satisfies DoctorCheckFinding;
    }
    const entriesResult = yield* fs.readDirectory(auditDir).pipe(Effect.result);
    if (Result.isFailure(entriesResult)) {
      return {
        id: "audit-ledger",
        severity: "error",
        summary: `Could not list externalized audit directory ${auditDir}.`,
        healable: false,
        healed: false,
        elapsedMs: yield* elapsedMillisSince(startNanos),
      } satisfies DoctorCheckFinding;
    }
    const monthlySegments = entriesResult.success
      .filter((name) => /^\d{4}-\d{2}\.jsonl$/.test(name))
      .toSorted();
    const jsonlNames =
      monthlySegments.length > 0
        ? monthlySegments
        : entriesResult.success.filter((name) => name.endsWith(".jsonl")).toSorted();
    if (jsonlNames.length === 0) {
      return {
        id: "audit-ledger",
        severity: "ok",
        summary: "Externalized audit directory is empty (0 entries).",
        healable: false,
        healed: false,
        elapsedMs: yield* elapsedMillisSince(startNanos),
      } satisfies DoctorCheckFinding;
    }
    files = jsonlNames.map((name) => path.join(auditDir, name));
  }

  const verification = yield* verifyAuditFiles(files);
  return {
    id: "audit-ledger",
    severity: verification.severity,
    summary: verification.summary,
    healable: false,
    healed: false,
    elapsedMs: yield* elapsedMillisSince(startNanos),
  } satisfies DoctorCheckFinding;
});

export const runGuidedDoctorChecks = Effect.fn("DoctorChecks.runGuidedDoctorChecks")(function* (
  input: GuidedDoctorCheckInput,
): Effect.fn.Return<
  GuidedDoctorCheckReport,
  never,
  FileSystem.FileSystem | Path.Path | Digest.Digest
> {
  const startNanos = yield* Clock.monotonicTimeNanos;
  const findings = yield* Effect.all([
    checkStateDatabase(input),
    checkRuntimePidLock(input),
    checkAuditLedger(input),
  ]);
  const totalElapsedMs = yield* elapsedMillisSince(startNanos);
  return { findings, totalElapsedMs };
});
