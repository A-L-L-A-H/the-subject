import * as Effect from "effect/Effect";
import * as Schema from "effect/Schema";
import { expect, it } from "@effect/vitest";

import {
  CapabilityDenied,
  SandboxViolation,
  authorizeMcpRequest,
  filterAllowedTools,
  isMcpCapabilityAllowed,
  type CapabilityPolicy,
} from "./CapabilityGate.js";

const isSandboxViolation = Schema.is(SandboxViolation);

const policy: CapabilityPolicy = {
  allowed: {
    agent: ["tools.list", "tools.call", "resources.read"],
    auditor: ["tools.list"],
  },
  toolAllowlist: {
    agent: ["search", "summarize"],
    auditor: ["search"],
  },
};

it("checks capability grants explicitly", () => {
  expect(isMcpCapabilityAllowed(policy, "agent", "tools.call")).toBe(true);
  expect(isMcpCapabilityAllowed(policy, "auditor", "tools.call")).toBe(false);
  expect(isMcpCapabilityAllowed(policy, "unknown", "tools.list")).toBe(false);
  expect(filterAllowedTools(policy, "agent", ["search", "execute"])).toEqual(["search"]);
  expect(filterAllowedTools(policy, "auditor", ["search"])).toEqual([]);
});

it.effect("authorizes an allowed tool invocation", () =>
  Effect.gen(function* () {
    const authorized = yield* authorizeMcpRequest(policy, {
      subject: "agent",
      capability: "tools.call",
      tool: "search",
      args: { query: "evidence" },
    });
    expect(authorized.tool).toBe("search");
  }),
);

it.effect("fails closed for denied capabilities and tools", () =>
  Effect.gen(function* () {
    const denied = yield* authorizeMcpRequest(policy, {
      subject: "auditor",
      capability: "tools.call",
      tool: "search",
    }).pipe(Effect.flip);
    expect(denied).toBeInstanceOf(CapabilityDenied);
    const blocked = yield* authorizeMcpRequest(policy, {
      subject: "agent",
      capability: "tools.call",
      tool: "execute",
    }).pipe(Effect.flip);
    expect(blocked).toBeInstanceOf(SandboxViolation);
    if (isSandboxViolation(blocked)) {
      expect(blocked.reason).toBe("tool not allowlisted");
    }
  }),
);

it.effect("rejects proxy and prototype-pollution arguments", () =>
  Effect.gen(function* () {
    const proxy = yield* authorizeMcpRequest(policy, {
      subject: "agent",
      capability: "tools.call",
      tool: "search",
      args: { __proto__: { polluted: true } },
    }).pipe(Effect.flip);
    expect(proxy).toBeInstanceOf(SandboxViolation);
  }),
);
