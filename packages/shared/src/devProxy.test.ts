import { describe, expect, it } from "vite-plus/test";
import { DEV_PROXIED_PATH_PREFIXES, isDevProxiedPath } from "./devProxy.ts";

describe("devProxy", () => {
  it("includes /v1 alongside core server route prefixes", () => {
    expect(DEV_PROXIED_PATH_PREFIXES).toContain("/v1");
    expect(DEV_PROXIED_PATH_PREFIXES).toContain("/api");
    expect(DEV_PROXIED_PATH_PREFIXES).toContain("/oauth");
    expect(DEV_PROXIED_PATH_PREFIXES).toContain("/.well-known");
    expect(DEV_PROXIED_PATH_PREFIXES).toContain("/ws");
    expect(DEV_PROXIED_PATH_PREFIXES).toContain("/mcp");
  });

  it("matches exact prefixes and nested routes without matching unrelated siblings", () => {
    expect(isDevProxiedPath("/v1")).toBe(true);
    expect(isDevProxiedPath("/v1/chat/completions")).toBe(true);
    expect(isDevProxiedPath("/v1/messages")).toBe(true);
    expect(isDevProxiedPath("/v1/responses")).toBe(true);
    expect(isDevProxiedPath("/v1/embeddings")).toBe(true);
    expect(isDevProxiedPath("/v10/other")).toBe(false);
    expect(isDevProxiedPath("/assets/app.js")).toBe(false);
  });
});
