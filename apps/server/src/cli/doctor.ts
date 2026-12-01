import { DATABASE_COMPACTION_RECOMMENDED_BYTES } from "@thesubject/contracts";
import * as Clock from "effect/Clock";
import * as Console from "effect/Console";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";
import * as Option from "effect/Option";
import { Command, Flag, GlobalFlag, Prompt } from "effect/cli";

import * as BootService from "../cloud/bootService.ts";
import * as DoctorChecks from "../doctor/DoctorChecks.ts";
import * as DatabaseMaintenance from "../persistence/DatabaseMaintenance.ts";
import * as ServerOwnership from "../serverOwnership.ts";
import { isProcessAlive, readPersistedServerRuntimeState } from "../serverRuntimeState.ts";
import { projectLocationFlags, resolveCliAuthConfig } from "./config.ts";
import * as CliService from "./service.ts";

const formatElapsed = (nanos: bigint) => {
  const seconds = Number(nanos / 1_000_000_000n);
  return `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, "0")}`;
};

const COMPACT_STEP_LABELS: Record<DatabaseMaintenance.DatabaseCompactStep, string> = {
  "prune-events": "Removing superseded events",
  vacuum: "Rewriting the database file",
  "rebuild-search": "Rebuilding the search index",
  checkpoint: "Flushing the write-ahead log",
};

// Holding the server lock refuses a server launched mid-repair, such as one started over SSH.
// Lock only: acquireServerOwnership would also refuse the older service doctor just stopped.
const lockServerHome = Effect.fn("runDoctor.lockServerHome")(function* (paths: {
  readonly dbPath: string;
  readonly serverRuntimeStatePath: string;
}) {
  yield* ServerOwnership.holdServerOwnershipLock(paths.serverRuntimeStatePath).pipe(
    Effect.catchTags({
      ServerAlreadyRunningError: Effect.fn("runDoctor.nameServerHolder")(function* (cause) {
        const owner = yield* readPersistedServerRuntimeState(paths.serverRuntimeStatePath).pipe(
          Effect.map(Option.filter((state) => isProcessAlive(state.pid))),
          Effect.orElseSucceed(() => Option.none()),
        );
        return yield* new DatabaseMaintenance.DatabaseInUseError({
          path: paths.dbPath,
          cause,
          ...(Option.isSome(owner) && {
            pid: owner.value.pid,
            serviceManaged: owner.value.serviceManaged === true,
          }),
        });
      }),
    }),
  );
});

const printGuidedReport = Effect.fn("runDoctor.printGuidedReport")(function* (
  report: DoctorChecks.GuidedDoctorCheckReport,
) {
  yield* Console.log("Guided checks:");
  for (const finding of report.findings) {
    const tag = finding.severity.toUpperCase();
    const suffix = finding.healed ? " (healed)" : finding.healable ? " (healable)" : "";
    yield* Console.log(
      `  [${tag}] ${finding.id}: ${finding.summary}${suffix} (${finding.elapsedMs.toFixed(1)}ms)`,
    );
  }
});

export const runDoctor = Effect.fn("runDoctor")(function* (
  paths: {
    readonly dbPath: string;
    readonly serverRuntimeStatePath: string;
    readonly stateDir?: string;
    readonly auditDir?: string;
    readonly auditFilePath?: string;
  },
  options: {
    readonly fix: boolean;
    readonly heal?: boolean;
    readonly dryRun: boolean;
    readonly interactive?: boolean;
  },
) {
  const databasePath = paths.dbPath;
  const applyRecommended = options.fix || options.heal === true;
  const maintenance = yield* DatabaseMaintenance.DatabaseMaintenance;
  const status = yield* maintenance.inspect(databasePath).pipe(
    Effect.map((inspected) => inspected),
    Effect.catchTags({ DatabaseMissingError: () => Effect.succeed(null) }),
  );

  if (status === null) {
    const guidedReport = yield* DoctorChecks.runGuidedDoctorChecks({
      stateDir: paths.stateDir,
      dbPath: databasePath,
      serverRuntimeStatePath: paths.serverRuntimeStatePath,
      auditDir: paths.auditDir,
      auditFilePath: paths.auditFilePath,
      heal: applyRecommended && !options.dryRun,
      dryRun: options.dryRun,
    });
    yield* printGuidedReport(guidedReport);
    if (options.dryRun) {
      yield* Console.log("\nDry run: nothing changed.");
      return;
    }
    const hasHealable = guidedReport.findings.some(
      (finding) => finding.healable && !finding.healed,
    );
    if (!applyRecommended && hasHealable) {
      yield* Console.log(
        "\nRun in a terminal to choose repairs, or pass --heal or --fix for the recommended ones.",
      );
    }
    return;
  }

  yield* Console.log(
    `Database: ${DoctorChecks.formatBytes(status.databaseBytes)}, ${DoctorChecks.formatBytes(status.reclaimableBytes)} reclaimable.`,
  );
  const legacyRecords = status.legacyOnlyRecords;
  if (status.legacyDatabaseBytes !== null) {
    yield* Console.log(
      `Database from before 0.1.0: ${DoctorChecks.formatBytes(status.legacyDatabaseBytes)}, kept for rolling back.`,
    );
    if (legacyRecords === null) {
      yield* Console.log(
        "  Could not check for missing projects or threads. Keep the old database.",
      );
    } else if (legacyRecords.projects > 0 || legacyRecords.threads > 0) {
      yield* Console.log(
        `  The current database is missing legacy records. Projects missing: ${legacyRecords.projects}. Threads missing: ${legacyRecords.threads}. Keep the old database for recovery.`,
      );
    }
  }

  const guidedReport = yield* DoctorChecks.runGuidedDoctorChecks({
    stateDir: paths.stateDir,
    dbPath: databasePath,
    serverRuntimeStatePath: paths.serverRuntimeStatePath,
    auditDir: paths.auditDir,
    auditFilePath: paths.auditFilePath,
    heal: applyRecommended && !options.dryRun,
    dryRun: options.dryRun,
    databaseStatus: status,
  });
  yield* printGuidedReport(guidedReport);

  const repairs = [
    ...(status.incrementalVacuumEnabled && status.reclaimableBytes === 0
      ? []
      : [
          {
            id: "database" as const,
            title: "Reclaim database space",
            description: `${
              status.incrementalVacuumEnabled
                ? "Returns unused space to disk."
                : "Returns unused space to disk and turns on automatic shrinking."
            }\n  Rewrites the whole ${DoctorChecks.formatBytes(status.databaseBytes)} database, which can take more than an hour on a large database or slow disk.\n  Pauses the background service, if installed, while it runs and may need temporary disk space.`,
            recommended:
              !status.incrementalVacuumEnabled ||
              status.reclaimableBytes >= DATABASE_COMPACTION_RECOMMENDED_BYTES,
          },
        ]),
    ...(status.legacyDatabaseBytes === null ||
    legacyRecords === null ||
    legacyRecords.projects > 0 ||
    legacyRecords.threads > 0
      ? []
      : [
          {
            id: "legacy" as const,
            title: "Delete the database from before 0.1.0",
            description: `Frees ${DoctorChecks.formatBytes(status.legacyDatabaseBytes)}.\n  Warning: after this, a The Subject version before 0.1.0 starts with no threads or settings, so you can no longer roll back.`,
            recommended: false,
          },
        ]),
  ];
  const healableGuided = guidedReport.findings.filter(
    (finding) => finding.healable && !finding.healed && finding.id !== "state-database",
  );
  const healedGuided = guidedReport.findings.filter((finding) => finding.healed);

  if (repairs.length === 0 && healableGuided.length === 0) {
    yield* Console.log(healedGuided.length > 0 ? "Guided healing complete." : "Nothing to repair.");
    if (options.dryRun) {
      yield* Console.log("\nDry run: nothing changed.");
    }
    return;
  }
  for (const repair of repairs) {
    yield* Console.log(
      `\n${repair.title}${repair.recommended ? " (recommended)" : ""}\n  ${repair.description}`,
    );
  }
  for (const finding of healableGuided) {
    yield* Console.log(`\nClear stale server runtime lock (recommended)\n  ${finding.summary}`);
  }
  if (options.dryRun) {
    yield* Console.log("\nDry run: nothing changed.");
    return;
  }
  const interactive = options.interactive ?? Boolean(process.stdin.isTTY && process.stdout.isTTY);
  if (!applyRecommended && !interactive) {
    yield* Console.log(
      "\nRun in a terminal to choose repairs, or pass --heal or --fix for the recommended ones.",
    );
    return;
  }
  const interactiveChoices = [
    ...repairs.map((repair) => ({
      title: repair.title + (repair.recommended ? " (recommended)" : ""),
      value: repair.id as "database" | "legacy" | "runtime-pid-lock",
      selected: repair.recommended,
    })),
    ...healableGuided.map((finding) => ({
      title: `Clear stale server runtime lock (${finding.id}) (recommended)`,
      value: "runtime-pid-lock" as const,
      selected: true,
    })),
  ];
  const selected = applyRecommended
    ? repairs.filter((repair) => repair.recommended).map((repair) => repair.id)
    : yield* Prompt.run(
        Prompt.MultiSelect({
          message: "Choose repairs to run",
          choices: interactiveChoices,
        }),
      ).pipe(Effect.catchTags({ QuitError: () => Effect.succeed([]) }));
  if (selected.includes("runtime-pid-lock")) {
    yield* DoctorChecks.runGuidedDoctorChecks({
      stateDir: paths.stateDir,
      dbPath: databasePath,
      serverRuntimeStatePath: paths.serverRuntimeStatePath,
      auditDir: paths.auditDir,
      auditFilePath: paths.auditFilePath,
      heal: true,
      dryRun: false,
      databaseStatus: status,
    });
  }
  if (selected.length === 0 && healedGuided.length === 0) {
    yield* Console.log(
      applyRecommended
        ? "No recommended repairs; nothing changed."
        : "No repairs selected; nothing changed.",
    );
    return;
  }
  if (selected.includes("database")) {
    const service = yield* BootService.BootService;
    yield* Console.log("\nReclaiming database space. Each step is shown as it starts.");
    const startedAt = yield* Clock.monotonicTimeNanos;
    const reportStep = (step: DatabaseMaintenance.DatabaseCompactStep) =>
      Clock.monotonicTimeNanos.pipe(
        Effect.flatMap((now) =>
          Console.log(`  [${formatElapsed(now - startedAt)}] ${COMPACT_STEP_LABELS[step]}`),
        ),
      );
    // Report the repair before restarting, which can fail independently.
    yield* service.withStopped(
      lockServerHome(paths).pipe(
        Effect.andThen(maintenance.compact(databasePath, reportStep)),
        Effect.tap((result) =>
          Clock.monotonicTimeNanos.pipe(
            Effect.flatMap((now) =>
              Console.log(
                `Done in ${formatElapsed(now - startedAt)}: ${DoctorChecks.formatBytes(result.beforeBytes)} -> ${DoctorChecks.formatBytes(result.afterBytes)}, ${result.deletedEventCount} superseded ${result.deletedEventCount === 1 ? "event" : "events"} removed.`,
              ),
            ),
          ),
        ),
        Effect.scoped,
      ),
    );
  }
  if (selected.includes("legacy")) {
    // Only pre-0.1.0 servers use this file; removal refuses while they hold it open.
    yield* maintenance.removeLegacyDatabase(databasePath);
    yield* Console.log("\nDeleted the database from before 0.1.0.");
  }
});

export const doctorCommand = Command.make("doctor", {
  ...projectLocationFlags,
  fix: Flag.Boolean("fix").pipe(
    Flag.withDescription("Apply the recommended repairs without prompting."),
    Flag.withDefault(false),
  ),
  heal: Flag.Boolean("heal").pipe(
    Flag.withDescription("Run guided diagnostics and apply safe non-destructive healing."),
    Flag.withDefault(false),
  ),
  dryRun: Flag.Boolean("dry-run").pipe(
    Flag.withDescription("Show the repairs without changing anything, even with --fix or --heal."),
    Flag.withDefault(false),
  ),
}).pipe(
  Command.withDescription(
    "Inspect this The Subject data directory and repair it. Pauses and restarts the background service as needed.",
  ),
  Command.withHandler((flags) =>
    Effect.gen(function* () {
      const logLevel = yield* GlobalFlag.LogLevel;
      const config = yield* resolveCliAuthConfig(flags, logLevel, {
        prepareDirectories: !flags.dryRun,
      });
      yield* runDoctor(config, {
        fix: flags.fix,
        heal: flags.heal,
        dryRun: flags.dryRun,
      }).pipe(Effect.provide(Layer.merge(DatabaseMaintenance.layer, CliService.layer(config))));
    }),
  ),
);
