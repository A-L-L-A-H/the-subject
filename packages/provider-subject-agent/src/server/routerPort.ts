import {
  LlmRouterErrorCategory,
  type LlmRouterModelInfo,
  type ProviderInstanceId,
  type ProviderThreadId,
  type ThreadId,
} from "@thesubject/contracts";
import type {
  CanonicalChatRequest,
  CanonicalChatResponse,
  CanonicalStreamChunk,
} from "@thesubject/llm-router/types";
import * as Context from "effect/Context";
import * as DateTime from "effect/DateTime";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";
import * as Ref from "effect/Ref";
import * as Schema from "effect/Schema";
import type * as Stream from "effect/Stream";

export class SubjectAgentRouterError extends Schema.TaggedError<
  SubjectAgentRouterError,
  { readonly brand: unique symbol }
>()("SubjectAgentRouterError", {
  operation: Schema.Literals(["chat", "stream", "listModels"]),
  message: Schema.String,
  code: Schema.optional(Schema.String),
  category: Schema.optional(LlmRouterErrorCategory),
  httpStatus: Schema.optional(Schema.Int),
  retryAfterMs: Schema.optional(Schema.Number),
  resetAt: Schema.optional(Schema.String),
  cause: Schema.optional(Schema.Defect()),
}) {}

export interface SubjectAgentRouterCallOptions {
  readonly threadId?: ThreadId | undefined;
  readonly providerThreadId?: ProviderThreadId | undefined;
  readonly taskKind?: string | undefined;
  readonly language?: string | undefined;
  readonly repoKey?: string | undefined;
}

export interface SubjectAgentExecutionTruthInput {
  readonly providerModelKey: string;
  readonly repoKey: string;
  readonly language: string;
  readonly taskKind: string;
  readonly passed: boolean;
  readonly checkName?: string | undefined;
  readonly exitCode?: number | undefined;
}

export class SubjectAgentRouterPort extends Context.Service<
  SubjectAgentRouterPort,
  {
    readonly chat: (
      request: CanonicalChatRequest,
      options?: SubjectAgentRouterCallOptions,
    ) => Effect.Effect<CanonicalChatResponse, SubjectAgentRouterError>;
    readonly stream: (
      request: CanonicalChatRequest,
      options?: SubjectAgentRouterCallOptions,
    ) => Stream.Stream<CanonicalStreamChunk, SubjectAgentRouterError>;
    readonly listModels: (input?: {
      readonly includeDisabled?: boolean | undefined;
    }) => Effect.Effect<ReadonlyArray<LlmRouterModelInfo>, SubjectAgentRouterError>;
    readonly recordExecutionTruth: (input: SubjectAgentExecutionTruthInput) => Effect.Effect<void>;
  }
>()("@thesubject/provider-subject-agent/server/routerPort/SubjectAgentRouterPort") {}

export const SubjectAgentStoredMessageRole = Schema.Literals([
  "system",
  "developer",
  "user",
  "assistant",
  "tool",
]);
export type SubjectAgentStoredMessageRole = typeof SubjectAgentStoredMessageRole.Type;

export interface SubjectAgentThreadRecord {
  readonly providerThreadId: string;
  readonly appThreadId: string | null;
  readonly providerInstanceId: string;
  readonly cwd: string;
  readonly modelId: string;
  readonly forkedFromThreadId: string | null;
  readonly forkedUpToTurnOrdinal: number | null;
  readonly compactedSummary: string | null;
  readonly compactedUpToTurnOrdinal: number | null;
  readonly compactedAt: string | null;
  readonly createdAt: string;
  readonly updatedAt: string;
}

export interface SubjectAgentStoredMessageInput {
  readonly role: SubjectAgentStoredMessageRole;
  readonly contentJson: string;
  readonly tokenEstimate?: number | undefined;
}

export interface SubjectAgentStoredMessage {
  readonly id: number;
  readonly providerThreadId: string;
  readonly turnOrdinal: number;
  readonly seq: number;
  readonly role: SubjectAgentStoredMessageRole;
  readonly contentJson: string;
  readonly tokenEstimate: number;
  readonly createdAt: string;
}

export interface SubjectAgentReadMessagesResult {
  readonly compactedSummary: string | null;
  readonly compactedUpToTurnOrdinal: number | null;
  readonly messages: ReadonlyArray<SubjectAgentStoredMessage>;
}

export class SubjectAgentSessionPortError extends Schema.TaggedError<
  SubjectAgentSessionPortError,
  { readonly brand: unique symbol }
>()("SubjectAgentSessionPortError", {
  operation: Schema.String,
  providerThreadId: Schema.String,
  message: Schema.String,
  cause: Schema.optional(Schema.Defect()),
}) {}

export class SubjectAgentSessionPort extends Context.Service<
  SubjectAgentSessionPort,
  {
    readonly ensureThread: (input: {
      readonly providerThreadId: ProviderThreadId | string;
      readonly appThreadId?: ThreadId | string | null | undefined;
      readonly providerInstanceId: ProviderInstanceId | string;
      readonly cwd: string;
      readonly modelId: string;
    }) => Effect.Effect<SubjectAgentThreadRecord, SubjectAgentSessionPortError>;
    readonly getThread: (
      providerThreadId: ProviderThreadId | string,
    ) => Effect.Effect<SubjectAgentThreadRecord | null, SubjectAgentSessionPortError>;
    readonly appendMessages: (input: {
      readonly providerThreadId: ProviderThreadId | string;
      readonly turnOrdinal: number;
      readonly messages: ReadonlyArray<SubjectAgentStoredMessageInput>;
    }) => Effect.Effect<ReadonlyArray<SubjectAgentStoredMessage>, SubjectAgentSessionPortError>;
    readonly readMessages: (input: {
      readonly providerThreadId: ProviderThreadId | string;
      readonly upToTurnOrdinal?: number | undefined;
      readonly includeCompacted?: boolean | undefined;
    }) => Effect.Effect<SubjectAgentReadMessagesResult, SubjectAgentSessionPortError>;
    readonly rollbackToTurnOrdinal: (input: {
      readonly providerThreadId: ProviderThreadId | string;
      readonly targetTurnOrdinal: number;
    }) => Effect.Effect<void, SubjectAgentSessionPortError>;
    readonly forkThread: (input: {
      readonly sourceProviderThreadId: ProviderThreadId | string;
      readonly targetProviderThreadId: ProviderThreadId | string;
      readonly targetAppThreadId?: ThreadId | string | null | undefined;
      readonly upToTurnOrdinal?: number | undefined;
    }) => Effect.Effect<SubjectAgentThreadRecord, SubjectAgentSessionPortError>;
    readonly markCompacted: (input: {
      readonly providerThreadId: ProviderThreadId | string;
      readonly upToTurnOrdinal: number;
      readonly summary: string;
    }) => Effect.Effect<void, SubjectAgentSessionPortError>;
  }
>()("@thesubject/provider-subject-agent/server/routerPort/SubjectAgentSessionPort") {}

interface InMemorySessionState {
  readonly threads: Map<string, SubjectAgentThreadRecord>;
  readonly messages: Map<string, Array<SubjectAgentStoredMessage>>;
  nextMessageId: number;
}

export const makeInMemorySubjectAgentSessionPort = Effect.fn("makeInMemorySubjectAgentSessionPort")(
  function* () {
    const stateRef = yield* Ref.make<InMemorySessionState>({
      threads: new Map(),
      messages: new Map(),
      nextMessageId: 1,
    });

    const collectLineage = (state: InMemorySessionState, rootId: string) => {
      const slices: Array<{
        readonly threadId: string;
        readonly minExclusive: number | null;
        readonly maxInclusive: number | null;
      }> = [];
      let current = state.threads.get(rootId) ?? null;
      let ceiling: number | null = null;
      const visited = new Set<string>();
      while (current !== null && !visited.has(current.providerThreadId)) {
        visited.add(current.providerThreadId);
        const minExclusive =
          current.forkedFromThreadId !== null && current.forkedUpToTurnOrdinal !== null
            ? current.forkedUpToTurnOrdinal
            : null;
        slices.push({
          threadId: current.providerThreadId,
          minExclusive,
          maxInclusive: ceiling,
        });
        if (current.forkedFromThreadId === null) break;
        ceiling =
          current.forkedUpToTurnOrdinal === null
            ? ceiling
            : ceiling === null
              ? current.forkedUpToTurnOrdinal
              : Math.min(ceiling, current.forkedUpToTurnOrdinal);
        current = state.threads.get(current.forkedFromThreadId) ?? null;
      }
      return slices.reverse();
    };

    const readThreadMessages = (
      state: InMemorySessionState,
      threadId: string,
      upToTurnOrdinal?: number,
      includeCompacted = false,
    ): SubjectAgentReadMessagesResult => {
      const thread = state.threads.get(threadId);
      if (!thread) {
        return { compactedSummary: null, compactedUpToTurnOrdinal: null, messages: [] };
      }
      const compactedFloor =
        !includeCompacted && thread.compactedUpToTurnOrdinal !== null
          ? thread.compactedUpToTurnOrdinal
          : null;
      const slices = collectLineage(state, threadId);
      const out: Array<SubjectAgentStoredMessage> = [];
      for (const slice of slices) {
        const list = state.messages.get(slice.threadId) ?? [];
        for (const message of list) {
          if (slice.minExclusive !== null && message.turnOrdinal <= slice.minExclusive) continue;
          if (slice.maxInclusive !== null && message.turnOrdinal > slice.maxInclusive) continue;
          if (compactedFloor !== null && message.turnOrdinal <= compactedFloor) continue;
          if (upToTurnOrdinal !== undefined && message.turnOrdinal > upToTurnOrdinal) continue;
          out.push(message);
        }
      }
      out.sort((left, right) =>
        left.turnOrdinal !== right.turnOrdinal
          ? left.turnOrdinal - right.turnOrdinal
          : left.seq - right.seq,
      );
      return {
        compactedSummary: includeCompacted ? null : thread.compactedSummary,
        compactedUpToTurnOrdinal: includeCompacted ? null : thread.compactedUpToTurnOrdinal,
        messages: out,
      };
    };

    return SubjectAgentSessionPort.of({
      ensureThread: Effect.fn("InMemorySessionPort.ensureThread")(function* (input) {
        const now = DateTime.formatIso(yield* DateTime.now);
        return yield* Ref.modify(stateRef, (state) => {
          const existing = state.threads.get(input.providerThreadId);
          const record: SubjectAgentThreadRecord = existing
            ? {
                ...existing,
                appThreadId: input.appThreadId ?? existing.appThreadId,
                cwd: input.cwd,
                modelId: input.modelId,
                updatedAt: now,
              }
            : {
                providerThreadId: input.providerThreadId,
                appThreadId: input.appThreadId ?? null,
                providerInstanceId: input.providerInstanceId,
                cwd: input.cwd,
                modelId: input.modelId,
                forkedFromThreadId: null,
                forkedUpToTurnOrdinal: null,
                compactedSummary: null,
                compactedUpToTurnOrdinal: null,
                compactedAt: null,
                createdAt: now,
                updatedAt: now,
              };
          state.threads.set(input.providerThreadId, record);
          return [record, state];
        });
      }),

      getThread: Effect.fn("InMemorySessionPort.getThread")(function (providerThreadId) {
        return Ref.get(stateRef).pipe(
          Effect.map((state) => state.threads.get(providerThreadId) ?? null),
        );
      }),

      appendMessages: Effect.fn("InMemorySessionPort.appendMessages")(function* (input) {
        const now = DateTime.formatIso(yield* DateTime.now);
        const thread = (yield* Ref.get(stateRef)).threads.get(input.providerThreadId);
        if (!thread) {
          return yield* new SubjectAgentSessionPortError({
            operation: "appendMessages",
            providerThreadId: input.providerThreadId,
            message: `Thread ${input.providerThreadId} does not exist.`,
          });
        }
        return yield* Ref.modify(stateRef, (state) => {
          const existing = state.messages.get(input.providerThreadId) ?? [];
          const maxSeq = existing
            .filter((message) => message.turnOrdinal === input.turnOrdinal)
            .reduce((max, message) => Math.max(max, message.seq), -1);
          let nextSeq = maxSeq + 1;
          const appended: Array<SubjectAgentStoredMessage> = [];
          for (const msg of input.messages) {
            const stored: SubjectAgentStoredMessage = {
              id: state.nextMessageId++,
              providerThreadId: input.providerThreadId,
              turnOrdinal: input.turnOrdinal,
              seq: nextSeq++,
              role: msg.role,
              contentJson: msg.contentJson,
              tokenEstimate: Math.max(0, Math.trunc(msg.tokenEstimate ?? 0)),
              createdAt: now,
            };
            existing.push(stored);
            appended.push(stored);
          }
          state.messages.set(input.providerThreadId, existing);
          const current = state.threads.get(input.providerThreadId);
          if (current) {
            state.threads.set(input.providerThreadId, { ...current, updatedAt: now });
          }
          return [appended, state];
        });
      }),

      readMessages: Effect.fn("InMemorySessionPort.readMessages")(function (input) {
        return Ref.get(stateRef).pipe(
          Effect.map((state) =>
            readThreadMessages(
              state,
              input.providerThreadId,
              input.upToTurnOrdinal,
              input.includeCompacted,
            ),
          ),
        );
      }),

      rollbackToTurnOrdinal: Effect.fn("InMemorySessionPort.rollbackToTurnOrdinal")(
        function* (input) {
          const now = DateTime.formatIso(yield* DateTime.now);
          yield* Ref.update(stateRef, (state) => {
            const thread = state.threads.get(input.providerThreadId);
            if (!thread) return state;
            const parentMessages = state.messages.get(input.providerThreadId) ?? [];
            for (const [childId, child] of state.threads.entries()) {
              if (
                child.forkedFromThreadId === input.providerThreadId &&
                (child.forkedUpToTurnOrdinal === null ||
                  child.forkedUpToTurnOrdinal > input.targetTurnOrdinal)
              ) {
                const existingChild = state.messages.get(childId) ?? [];
                const ceiling = child.forkedUpToTurnOrdinal;
                const preserved = parentMessages.filter(
                  (m) =>
                    m.turnOrdinal > input.targetTurnOrdinal &&
                    (ceiling === null || m.turnOrdinal <= ceiling),
                );
                state.messages.set(childId, [...preserved, ...existingChild]);
                state.threads.set(childId, {
                  ...child,
                  forkedUpToTurnOrdinal: input.targetTurnOrdinal,
                  updatedAt: now,
                });
              }
            }
            state.messages.set(
              input.providerThreadId,
              parentMessages.filter((message) => message.turnOrdinal <= input.targetTurnOrdinal),
            );
            const clampFork =
              thread.forkedFromThreadId !== null &&
              (thread.forkedUpToTurnOrdinal === null ||
                thread.forkedUpToTurnOrdinal > input.targetTurnOrdinal);
            const clearCompaction =
              thread.compactedUpToTurnOrdinal !== null &&
              thread.compactedUpToTurnOrdinal > input.targetTurnOrdinal;
            state.threads.set(input.providerThreadId, {
              ...thread,
              forkedUpToTurnOrdinal: clampFork
                ? input.targetTurnOrdinal
                : thread.forkedUpToTurnOrdinal,
              compactedSummary: clearCompaction ? null : thread.compactedSummary,
              compactedUpToTurnOrdinal: clearCompaction ? null : thread.compactedUpToTurnOrdinal,
              compactedAt: clearCompaction ? null : thread.compactedAt,
              updatedAt: now,
            });
            return state;
          });
        },
      ),

      forkThread: Effect.fn("InMemorySessionPort.forkThread")(function* (input) {
        const now = DateTime.formatIso(yield* DateTime.now);
        const state = yield* Ref.get(stateRef);
        const source = state.threads.get(input.sourceProviderThreadId);
        if (!source) {
          return yield* new SubjectAgentSessionPortError({
            operation: "forkThread",
            providerThreadId: input.sourceProviderThreadId,
            message: `Source thread ${input.sourceProviderThreadId} does not exist.`,
          });
        }
        const existingMessages = readThreadMessages(
          state,
          source.providerThreadId,
          undefined,
          true,
        );
        const maxTurn = existingMessages.messages.reduce(
          (max, message) => Math.max(max, message.turnOrdinal),
          0,
        );
        const upToTurnOrdinal = input.upToTurnOrdinal ?? maxTurn;
        const inheritCompaction =
          source.compactedSummary !== null &&
          source.compactedUpToTurnOrdinal !== null &&
          source.compactedUpToTurnOrdinal <= upToTurnOrdinal;
        const forked: SubjectAgentThreadRecord = {
          providerThreadId: input.targetProviderThreadId,
          appThreadId: input.targetAppThreadId ?? null,
          providerInstanceId: source.providerInstanceId,
          cwd: source.cwd,
          modelId: source.modelId,
          forkedFromThreadId: source.providerThreadId,
          forkedUpToTurnOrdinal: upToTurnOrdinal,
          compactedSummary: inheritCompaction ? source.compactedSummary : null,
          compactedUpToTurnOrdinal: inheritCompaction ? source.compactedUpToTurnOrdinal : null,
          compactedAt: inheritCompaction ? source.compactedAt : null,
          createdAt: now,
          updatedAt: now,
        };
        yield* Ref.update(stateRef, (current) => {
          current.threads.set(forked.providerThreadId, forked);
          return current;
        });
        return forked;
      }),

      markCompacted: Effect.fn("InMemorySessionPort.markCompacted")(function* (input) {
        const now = DateTime.formatIso(yield* DateTime.now);
        const current = (yield* Ref.get(stateRef)).threads.get(input.providerThreadId);
        if (!current) {
          return yield* new SubjectAgentSessionPortError({
            operation: "markCompacted",
            providerThreadId: input.providerThreadId,
            message: `Thread ${input.providerThreadId} does not exist.`,
          });
        }
        yield* Ref.update(stateRef, (state) => {
          const existing = state.threads.get(input.providerThreadId);
          if (existing) {
            state.threads.set(input.providerThreadId, {
              ...existing,
              compactedSummary: input.summary,
              compactedUpToTurnOrdinal: input.upToTurnOrdinal,
              compactedAt: now,
              updatedAt: now,
            });
          }
          return state;
        });
      }),
    });
  },
);

export const inMemorySessionPortLayer = Layer.effect(
  SubjectAgentSessionPort,
  makeInMemorySubjectAgentSessionPort(),
);
