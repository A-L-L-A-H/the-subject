import * as McpProviderSessions from "@thesubject/provider-core/server/McpProviderSessions";
import { mcpToolPresentation } from "@thesubject/provider-core/server/mcpToolPresentation";
import * as Effect from "effect/Effect";

import type { SubjectAgentToolDefinition } from "./types.ts";

const MCP_PROTOCOL_VERSION = "2025-06-18";
const MCP_REQUEST_TIMEOUT_MS = 10_000;
const MCP_TOOL_PREFIX = "mcp__thesubject__";

export interface McpDiscoveredTool {
  readonly name: string;
  readonly description?: string | undefined;
  readonly inputSchema: Readonly<Record<string, unknown>>;
  readonly readOnlyHint: boolean;
}

export interface McpBridgeSession {
  readonly tools: ReadonlyArray<SubjectAgentToolDefinition>;
  readonly connected: boolean;
  readonly warning?: string | undefined;
}

interface JsonRpcPayload {
  readonly id?: number | string | undefined;
  readonly result?: unknown;
  readonly error?: { readonly message?: string | undefined } | undefined;
}

function serializeArgsJson(args: Record<string, unknown>, pretty: boolean): string {
  try {
    return pretty ? JSON.stringify(args, null, 2) : JSON.stringify(args);
  } catch {
    return "{}";
  }
}

function parseSseOrJson(body: string, contentType: string): JsonRpcPayload {
  if (contentType.includes("text/event-stream")) {
    for (const line of body.split("\n")) {
      const trimmed = line.startsWith("data:") ? line.slice(5).trim() : "";
      if (trimmed.length === 0) continue;
      const parsed = JSON.parse(trimmed) as JsonRpcPayload;
      if (parsed.id !== undefined || parsed.result !== undefined || parsed.error !== undefined) {
        return parsed;
      }
    }
    throw new Error("MCP SSE stream had no JSON-RPC payload.");
  }
  return JSON.parse(body) as JsonRpcPayload;
}

export type McpFetchLike = typeof fetch;

export function createMcpHttpClient(
  endpoint: string,
  authorizationHeader: string,
  fetchImpl: McpFetchLike = fetch,
) {
  let nextId = 1;
  let sessionId: string | undefined;

  const headers = (): Record<string, string> => ({
    accept: "application/json, text/event-stream",
    authorization: authorizationHeader.startsWith("Bearer ")
      ? authorizationHeader
      : `Bearer ${authorizationHeader}`,
    "content-type": "application/json",
    "mcp-protocol-version": MCP_PROTOCOL_VERSION,
    ...(sessionId === undefined ? {} : { "mcp-session-id": sessionId }),
  });

  const rpc = async (method: string, params?: unknown, timeoutMs = MCP_REQUEST_TIMEOUT_MS) => {
    const id = nextId++;
    const response = await fetchImpl(endpoint, {
      method: "POST",
      headers: headers(),
      body: JSON.stringify({ jsonrpc: "2.0", id, method, params }),
      signal: AbortSignal.timeout(timeoutMs),
    });
    const nextSession = response.headers.get("mcp-session-id");
    if (nextSession) sessionId = nextSession;
    const text = await response.text();
    if (!response.ok) {
      throw new Error(`MCP ${method} failed with HTTP ${response.status}`);
    }
    if (text.trim().length === 0) return undefined;
    const parsed = parseSseOrJson(text, response.headers.get("content-type") ?? "");
    if (parsed.error) {
      throw new Error(parsed.error.message ?? `MCP ${method} failed`);
    }
    return parsed.result;
  };

  return {
    connect: async () => {
      await rpc("initialize", {
        protocolVersion: MCP_PROTOCOL_VERSION,
        capabilities: {},
        clientInfo: { name: "subject-agent", version: "1.0.0" },
      });
      await fetchImpl(endpoint, {
        method: "POST",
        headers: headers(),
        body: JSON.stringify({ jsonrpc: "2.0", method: "notifications/initialized", params: {} }),
        signal: AbortSignal.timeout(MCP_REQUEST_TIMEOUT_MS),
      }).catch(() => undefined);
    },
    listTools: async (): Promise<ReadonlyArray<McpDiscoveredTool>> => {
      const discovered: Array<McpDiscoveredTool> = [];
      let cursor: string | undefined;
      do {
        const result = (await rpc("tools/list", cursor === undefined ? {} : { cursor })) as
          | {
              readonly tools?: ReadonlyArray<{
                readonly name?: unknown;
                readonly description?: unknown;
                readonly inputSchema?: unknown;
                readonly annotations?: { readonly readOnlyHint?: unknown } | undefined;
              }>;
              readonly nextCursor?: string | undefined;
            }
          | undefined;
        for (const tool of result?.tools ?? []) {
          if (typeof tool.name !== "string" || tool.name.trim().length === 0) continue;
          const schema =
            typeof tool.inputSchema === "object" && tool.inputSchema !== null
              ? (tool.inputSchema as Readonly<Record<string, unknown>>)
              : { type: "object", properties: {} };
          discovered.push({
            name: tool.name,
            description: typeof tool.description === "string" ? tool.description : undefined,
            inputSchema: {
              ...schema,
              type: schema["type"] ?? "object",
              ...(schema["properties"] === undefined ? { properties: {} } : {}),
            },
            readOnlyHint: tool.annotations?.readOnlyHint === true,
          });
        }
        cursor = result?.nextCursor;
      } while (cursor !== undefined);
      return discovered;
    },
    callTool: async (name: string, args: Record<string, unknown>) =>
      rpc("tools/call", { name, arguments: args }, 30_000),
  };
}

function formatMcpResult(result: unknown): { readonly text: string; readonly isError: boolean } {
  if (typeof result !== "object" || result === null) {
    return { text: String(result ?? ""), isError: false };
  }
  const record = result as {
    readonly isError?: unknown;
    readonly content?: ReadonlyArray<{ readonly type?: unknown; readonly text?: unknown }>;
    readonly structuredContent?: unknown;
  };
  const parts: Array<string> = [];
  if (Array.isArray(record.content)) {
    for (const part of record.content) {
      if (part?.type === "text" && typeof part.text === "string") {
        parts.push(part.text);
      }
    }
  }
  if (parts.length === 0 && record.structuredContent !== undefined) {
    parts.push(JSON.stringify(record.structuredContent));
  }
  return {
    text: parts.join("\n") || JSON.stringify(result),
    isError: record.isError === true,
  };
}

export const loadMcpBridgeTools = Effect.fn("SubjectAgent.loadMcpBridgeTools")(function* (input: {
  readonly threadId: McpProviderSessions.McpProviderSessions["Service"]["read"] extends (
    id: infer T,
  ) => unknown
    ? T
    : never;
  readonly enabled: boolean;
  readonly fetchImpl?: McpFetchLike | undefined;
}): Effect.fn.Return<McpBridgeSession, never, McpProviderSessions.McpProviderSessions> {
  if (!input.enabled) {
    return { tools: [], connected: false };
  }
  const mcpSessions = yield* McpProviderSessions.McpProviderSessions;
  const session = yield* mcpSessions.read(input.threadId);
  if (session === undefined) {
    return { tools: [], connected: false };
  }

  const client = createMcpHttpClient(
    session.endpoint,
    session.authorizationHeader,
    input.fetchImpl,
  );
  const discovered = yield* Effect.tryPromise({
    try: async () => {
      await client.connect();
      return await client.listTools();
    },
    catch: (error) => (error instanceof Error ? error.message : String(error)),
  }).pipe(Effect.result);

  if (discovered._tag === "Failure") {
    yield* Effect.logWarning("SubjectAgent MCP server unreachable; continuing without MCP tools.", {
      threadId: input.threadId,
      reason: discovered.failure,
    });
    return {
      tools: [],
      connected: false,
      warning: `The Subject MCP server was unreachable (${discovered.failure}); continuing without MCP tools.`,
    };
  }

  const tools: Array<SubjectAgentToolDefinition> = discovered.success.map((mcpTool) => {
    const publicName = `${MCP_TOOL_PREFIX}${mcpTool.name}`;
    return {
      category: mcpTool.readOnlyHint ? "read" : "mcp",
      definition: {
        name: publicName,
        description: mcpTool.description ?? `The Subject MCP tool ${mcpTool.name}`,
        inputSchema: mcpTool.inputSchema,
      },
      execute: Effect.fn(`SubjectAgent.mcp.${mcpTool.name}`)(function* (args, ctx) {
        if (!mcpTool.readOnlyHint) {
          const decision = yield* ctx.permissionGate.authorize({
            toolName: publicName,
            category: "mcp",
            requestKind: "mcp-elicitation",
            title: `Allow MCP tool ${mcpTool.name}?`,
            prompt: `Allow MCP tool ${mcpTool.name} with arguments:\n${serializeArgsJson(args, true)}`,
            approvalKey: `mcp:${mcpTool.name}:${serializeArgsJson(args, false)}`,
          });
          if (!decision.allowed) {
            return { output: decision.reason, isError: true };
          }
        }
        const callResult = yield* Effect.tryPromise({
          try: () => client.callTool(mcpTool.name, args),
          catch: (error) => (error instanceof Error ? error.message : String(error)),
        }).pipe(Effect.result);

        if (callResult._tag === "Failure") {
          return {
            output: `MCP tool ${mcpTool.name} failed: ${callResult.failure}`,
            isError: true,
          };
        }
        const formatted = formatMcpResult(callResult.success);
        return {
          output: formatted.text,
          isError: formatted.isError,
          itemOverride: {
            type: "dynamic_tool",
            toolName: publicName,
            ...mcpToolPresentation({ serverName: "thesubject", toolName: mcpTool.name }),
            input: args,
            output: formatted.text,
          },
        };
      }),
    };
  });

  return { tools, connected: true };
});
