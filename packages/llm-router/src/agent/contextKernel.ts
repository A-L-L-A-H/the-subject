// @effect-diagnostics globalDate:off -- Pure kernel gear-shift metadata defaults to wall-clock only when callers omit explicit nowMs.
import { sha256 } from "@noble/hashes/sha2";
import { bytesToHex, utf8ToBytes } from "@noble/hashes/utils";
import type {
  CanonicalChatRequest,
  CanonicalContentPart,
  CanonicalMessage,
  CanonicalThinkingConfig,
  CanonicalToolChoice,
  CanonicalToolDef,
} from "../types.ts";

export interface Zone0Config {
  readonly system: string;
  readonly tools?: ReadonlyArray<CanonicalToolDef> | undefined;
}

export interface Zone0State {
  readonly system: string;
  readonly tools: ReadonlyArray<CanonicalToolDef>;
  readonly hash: string;
}

export interface Zone1State {
  readonly version: number;
  readonly repoSkeleton: string;
  readonly hash: string;
}

export interface VolatileTailMetadata {
  readonly cwd?: string | undefined;
  readonly gitBranch?: string | undefined;
  readonly activeFiles?: ReadonlyArray<string> | undefined;
  readonly diagnosticsSummary?: string | undefined;
  readonly turnNumber?: number | undefined;
  readonly extra?: Readonly<Record<string, string>> | undefined;
}

export interface CompiledContextResult {
  readonly request: CanonicalChatRequest;
  readonly zone0Hash: string;
  readonly zone1Hash: string;
  readonly zone1Version: number;
  readonly prefixHash: string;
  readonly turnCount: number;
}

export interface ModelGearShiftRecord {
  readonly fromModel: string | null;
  readonly toModel: string;
  readonly reason: string;
  readonly tierDelta?: number | undefined;
  readonly turnNumber: number;
  readonly timestampMs: number;
}

export interface SwapModelInput {
  readonly toModel: string;
  readonly reason: string;
  readonly tierDelta?: number | undefined;
  readonly nowMs?: number | undefined;
}

export interface ContextKernel {
  readonly getZone0: () => Zone0State;
  readonly getZone1: () => Zone1State;
  readonly updateZone1: (repoSkeleton: string) => Zone1State;
  readonly appendTurn: (message: CanonicalMessage) => number;
  readonly appendTurns: (messages: ReadonlyArray<CanonicalMessage>) => number;
  readonly listTurns: () => ReadonlyArray<CanonicalMessage>;
  readonly setVolatileTail: (metadata: VolatileTailMetadata | undefined) => void;
  readonly getVolatileTail: () => VolatileTailMetadata | undefined;
  readonly swapModel: (input: SwapModelInput) => ModelGearShiftRecord;
  readonly getActiveModel: () => string | null;
  readonly listGearShifts: () => ReadonlyArray<ModelGearShiftRecord>;
  readonly compileRequest: (options: {
    readonly model: string;
    readonly temperature?: number | undefined;
    readonly maxTokens?: number | undefined;
    readonly stream?: boolean | undefined;
    readonly seed?: number | undefined;
    readonly toolChoice?: CanonicalToolChoice | undefined;
    readonly thinking?: CanonicalThinkingConfig | undefined;
  }) => CompiledContextResult;
}

function hashObject(value: unknown): string {
  return bytesToHex(sha256(utf8ToBytes(JSON.stringify(value))));
}

function formatVolatileTail(meta: VolatileTailMetadata): string {
  const lines: string[] = ["<volatile_context>"];
  if (meta.cwd) lines.push(`cwd: ${meta.cwd}`);
  if (meta.gitBranch) lines.push(`branch: ${meta.gitBranch}`);
  if (meta.turnNumber !== undefined) lines.push(`turn: ${meta.turnNumber}`);
  if (meta.activeFiles && meta.activeFiles.length > 0) {
    lines.push(`active_files: ${meta.activeFiles.join(", ")}`);
  }
  if (meta.diagnosticsSummary) {
    lines.push(`diagnostics: ${meta.diagnosticsSummary}`);
  }
  if (meta.extra) {
    for (const key of Object.keys(meta.extra).sort()) {
      const value = meta.extra[key];
      if (value !== undefined) lines.push(`${key}: ${value}`);
    }
  }
  lines.push("</volatile_context>");
  return lines.join("\n");
}

export function createContextKernel(options: {
  readonly zone0: Zone0Config;
  readonly initialRepoSkeleton?: string | undefined;
  readonly initialModel?: string | undefined;
}): ContextKernel {
  // Zone 0 is frozen at kernel creation so system+tools prefix cache remains immutable.
  const frozenTools: ReadonlyArray<CanonicalToolDef> = (options.zone0.tools ?? []).map(
    (tool, index, arr) =>
      index === arr.length - 1
        ? { ...tool, cacheControl: tool.cacheControl ?? { type: "ephemeral" } }
        : { ...tool },
  );
  const zone0State: Zone0State = {
    system: options.zone0.system,
    tools: frozenTools,
    hash: hashObject({ system: options.zone0.system, tools: frozenTools }),
  };

  let zone1State: Zone1State = {
    version: 1,
    repoSkeleton: options.initialRepoSkeleton ?? "",
    hash: hashObject({ version: 1, repoSkeleton: options.initialRepoSkeleton ?? "" }),
  };

  const turnLog: CanonicalMessage[] = [];
  const gearShifts: ModelGearShiftRecord[] = [];
  let activeModel: string | null = options.initialModel ?? null;
  let volatileTail: VolatileTailMetadata | undefined;

  return {
    getZone0() {
      return zone0State;
    },
    getZone1() {
      return zone1State;
    },
    updateZone1(repoSkeleton) {
      if (repoSkeleton === zone1State.repoSkeleton) {
        return zone1State;
      }
      const nextVersion = zone1State.version + 1;
      zone1State = {
        version: nextVersion,
        repoSkeleton,
        hash: hashObject({ version: nextVersion, repoSkeleton }),
      };
      return zone1State;
    },
    appendTurn(message) {
      turnLog.push({ ...message, frozen: false });
      return turnLog.length;
    },
    appendTurns(messages) {
      for (const message of messages) {
        turnLog.push({ ...message, frozen: false });
      }
      return turnLog.length;
    },
    listTurns() {
      return [...turnLog];
    },
    setVolatileTail(metadata) {
      volatileTail = metadata ? { ...metadata } : undefined;
    },
    getVolatileTail() {
      return volatileTail;
    },
    swapModel(input) {
      const record: ModelGearShiftRecord = {
        fromModel: activeModel,
        toModel: input.toModel,
        reason: input.reason,
        ...(input.tierDelta !== undefined ? { tierDelta: input.tierDelta } : {}),
        turnNumber: turnLog.length,
        timestampMs: input.nowMs ?? Date.now(),
      };
      activeModel = input.toModel;
      gearShifts.push(record);
      volatileTail = {
        ...volatileTail,
        extra: {
          ...volatileTail?.extra,
          active_model: input.toModel,
          gear_shift_reason: input.reason,
          ...(input.tierDelta !== undefined
            ? { gear_shift_tier_delta: String(input.tierDelta) }
            : {}),
        },
      };
      return record;
    },
    getActiveModel() {
      return activeModel;
    },
    listGearShifts() {
      return [...gearShifts];
    },
    compileRequest(opts) {
      if (activeModel === null) {
        activeModel = opts.model;
      }
      const systemParts: CanonicalContentPart[] = [
        {
          type: "text",
          text: zone0State.system,
          cacheControl: { type: "ephemeral" },
        },
      ];

      const messages: CanonicalMessage[] = [];
      if (zone1State.repoSkeleton.length > 0) {
        messages.push({
          role: "developer",
          content: `[Zone 1 Repo Skeleton v${zone1State.version}]\n${zone1State.repoSkeleton}`,
          frozen: true,
          cacheControl: { type: "ephemeral" },
        });
      }

      for (const turn of turnLog) {
        messages.push(turn);
      }

      if (volatileTail !== undefined) {
        const rendered = formatVolatileTail(volatileTail);
        messages.push({
          role: "user",
          content: rendered,
          frozen: false,
        });
      }

      const prefixHash = hashObject({
        zone0Hash: zone0State.hash,
        zone1Hash: zone1State.hash,
      });

      const request: CanonicalChatRequest = {
        model: opts.model,
        system: systemParts,
        messages,
        ...(zone0State.tools.length > 0 ? { tools: zone0State.tools } : {}),
        ...(opts.temperature !== undefined ? { temperature: opts.temperature } : {}),
        ...(opts.maxTokens !== undefined ? { maxTokens: opts.maxTokens } : {}),
        ...(opts.stream !== undefined ? { stream: opts.stream } : {}),
        ...(opts.seed !== undefined ? { seed: opts.seed } : {}),
        ...(opts.toolChoice !== undefined ? { toolChoice: opts.toolChoice } : {}),
        ...(opts.thinking !== undefined ? { thinking: opts.thinking } : {}),
      };

      return {
        request,
        zone0Hash: zone0State.hash,
        zone1Hash: zone1State.hash,
        zone1Version: zone1State.version,
        prefixHash,
        turnCount: turnLog.length,
      };
    },
  };
}
