import type {
  NodeId,
  OrchestrationV2TurnItem,
  ProviderDriverKind,
  ProviderInstanceId,
  ProviderThreadId,
  ProviderTurnId,
  RunId,
  ThreadId,
  TurnItemId,
} from "@thesubject/contracts";
import type { CanonicalToolDef } from "@thesubject/llm-router/types";
import type * as ProviderAdapter from "@thesubject/provider-core/server/ProviderAdapter";
import type * as Effect from "effect/Effect";
import type * as FileSystem from "effect/FileSystem";
import type * as Path from "effect/Path";
import type * as ChildProcessSpawner from "effect/process/ChildProcessSpawner";
import type * as ProviderHost from "@thesubject/provider-core/server/ProviderHost";
import type * as McpProviderSessions from "@thesubject/provider-core/server/McpProviderSessions";

import type { SubjectAgentSettings } from "../../settings.ts";

export type SubjectAgentToolCategory = "read" | "write" | "shell" | "plan" | "mcp" | "subagent";

export interface SubjectAgentApprovalCheckInput {
  readonly toolName: string;
  readonly category: SubjectAgentToolCategory;
  readonly requestKind: "command" | "file-change" | "mcp-elicitation";
  readonly title: string;
  readonly prompt: string;
  readonly approvalKey: string;
  readonly filePath?: string | undefined;
  readonly diffPreview?: string | undefined;
  readonly commandPreview?: string | undefined;
}

export type SubjectAgentPermissionDecision =
  | { readonly allowed: true }
  | { readonly allowed: false; readonly reason: string };

export interface SubjectAgentPermissionGate {
  readonly authorize: (
    input: SubjectAgentApprovalCheckInput,
  ) => Effect.Effect<SubjectAgentPermissionDecision>;
}

export interface SubagentRunRequest {
  readonly title: string;
  readonly prompt: string;
  readonly model?: string | undefined;
  readonly maxSteps?: number | undefined;
}

export interface SubagentRunResult {
  readonly status: "completed" | "failed" | "interrupted" | "cancelled";
  readonly output: string;
}

export interface SubjectAgentToolExecutionContext {
  readonly driver: ProviderDriverKind;
  readonly instanceId: ProviderInstanceId;
  readonly threadId: ThreadId;
  readonly runId: RunId;
  readonly rootNodeId: NodeId;
  readonly providerThreadId: ProviderThreadId;
  readonly providerTurnId: ProviderTurnId;
  readonly cwd: string;
  readonly extraRoots: ReadonlyArray<string>;
  readonly runtimePolicy: ProviderAdapter.ProviderAdapterV2RuntimePolicy;
  readonly settings: SubjectAgentSettings;
  readonly toolCallId: string;
  readonly itemId: TurnItemId;
  readonly nodeId: NodeId;
  readonly itemOrdinal: number;
  readonly emitEvent: (event: ProviderAdapter.ProviderAdapterV2Event) => Effect.Effect<void>;
  readonly permissionGate: SubjectAgentPermissionGate;
  readonly onFilesModified?: ((paths: ReadonlyArray<string>) => void) | undefined;
  readonly onCheckCompleted?:
    | ((check: {
        readonly checkName: string;
        readonly command: string;
        readonly exitCode: number;
        readonly rawOutput: string;
        readonly passed: boolean;
      }) => void)
    | undefined;
  readonly runSubagent?:
    | ((input: SubagentRunRequest) => Effect.Effect<SubagentRunResult>)
    | undefined;
}

export interface SubjectAgentToolResult {
  readonly output: string;
  readonly isError?: boolean | undefined;
  readonly itemOverride?: Partial<OrchestrationV2TurnItem> | undefined;
  readonly skipDefaultTurnItem?: boolean | undefined;
}

export type SubjectAgentToolServices =
  | FileSystem.FileSystem
  | Path.Path
  | ChildProcessSpawner.ChildProcessSpawner
  | ProviderHost.ProviderHost
  | McpProviderSessions.McpProviderSessions;

export interface SubjectAgentToolDefinition {
  readonly definition: CanonicalToolDef;
  readonly category: SubjectAgentToolCategory;
  readonly execute: (
    args: Record<string, unknown>,
    ctx: SubjectAgentToolExecutionContext,
  ) => Effect.Effect<SubjectAgentToolResult, never, SubjectAgentToolServices>;
}
