import * as Effect from "effect/Effect";
import * as Schema from "effect/Schema";

/**
 * Capability-gated MCP allowlist derived from mw-dock (MIT), plus a deny-by-default
 * sandbox/proxy guard so tool calls cannot cross trust boundaries.
 */

export const McpCapability = Schema.Literals([
  "tools.list",
  "tools.call",
  "resources.read",
  "prompts.get",
  "sampling.request",
]);
export type McpCapability = Schema.Schema.Type<typeof McpCapability>;

export class CapabilityDenied extends Schema.TaggedError<
  CapabilityDenied,
  { readonly brand: unique symbol }
>()("CapabilityDenied", {
  capability: Schema.String,
  subject: Schema.String,
}) {
  override get message(): string {
    return `Capability '${this.capability}' denied for subject '${this.subject}'.`;
  }
}

export class SandboxViolation extends Schema.TaggedError<
  SandboxViolation,
  { readonly brand: unique symbol }
>()("SandboxViolation", {
  tool: Schema.String,
  reason: Schema.String,
}) {
  override get message(): string {
    return `Sandbox violation for '${this.tool}': ${this.reason}`;
  }
}

export interface McpRequest {
  readonly subject: string;
  readonly capability: McpCapability;
  readonly tool?: string;
  readonly args?: Readonly<Record<string, unknown>>;
}

export interface CapabilityPolicy {
  readonly allowed: Readonly<Record<string, ReadonlyArray<McpCapability>>>;
  readonly toolAllowlist?: Readonly<Record<string, ReadonlyArray<string>>>;
  readonly deniedArgKeys?: ReadonlyArray<string>;
}

const defaultDeniedArgKeys: ReadonlyArray<string> = [
  "__proto__",
  "constructor",
  "prototype",
  "callback",
  "eval",
  "shell",
];

const isSandboxProxy = (value: unknown, depth = 0): boolean => {
  if (depth > 8 || value === null || typeof value !== "object") return false;
  if (Object.getPrototypeOf(value) !== Object.prototype && !Array.isArray(value)) return true;
  for (const [key, nested] of Object.entries(value)) {
    if (defaultDeniedArgKeys.includes(key) || isSandboxProxy(nested, depth + 1)) return true;
  }
  return false;
};

export const isMcpCapabilityAllowed = (
  policy: CapabilityPolicy,
  subject: string,
  capability: McpCapability,
): boolean => (policy.allowed[subject] ?? []).includes(capability);

export const authorizeMcpRequest = Effect.fn("CapabilityGate.authorize")(function* (
  policy: CapabilityPolicy,
  request: McpRequest,
) {
  if (!isMcpCapabilityAllowed(policy, request.subject, request.capability)) {
    return yield* new CapabilityDenied({
      capability: request.capability,
      subject: request.subject,
    });
  }
  if (request.tool !== undefined) {
    const tools = policy.toolAllowlist?.[request.subject] ?? [];
    if (!tools.includes(request.tool)) {
      return yield* new SandboxViolation({ tool: request.tool, reason: "tool not allowlisted" });
    }
  }
  if (request.args && isSandboxProxy(request.args)) {
    return yield* new SandboxViolation({
      tool: request.tool ?? "unknown",
      reason: "unsafe proxy argument",
    });
  }
  return request;
});

export const filterAllowedTools = (
  policy: CapabilityPolicy,
  subject: string,
  tools: ReadonlyArray<string>,
): ReadonlyArray<string> => {
  const allowedTools = policy.toolAllowlist?.[subject] ?? [];
  return tools.filter(
    (tool) => allowedTools.includes(tool) && isMcpCapabilityAllowed(policy, subject, "tools.call"),
  );
};
