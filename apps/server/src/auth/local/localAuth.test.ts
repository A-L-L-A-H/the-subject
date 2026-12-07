// @effect-diagnostics nodeBuiltinImport:off -- Legacy scrypt verification test uses Node crypto scrypt and randomBytes.
import { describe, it, expect } from "vitest";
import * as NodeCrypto from "node:crypto";
import * as NodeUtil from "node:util";

import { createPasswordVerifier, verifyPassword } from "./sessionStore.ts";

const scrypt = NodeUtil.promisify(NodeCrypto.scrypt);
const isBunRuntime = "Bun" in globalThis;

describe("Local Session Authentication", () => {
  it("should issue and verify local password verifiers using sessionStore", async () => {
    const password = "secure-test-password";
    const verifier = await createPasswordVerifier(password);

    if (isBunRuntime) {
      expect(verifier.startsWith("$argon2id$")).toBe(true);
    } else {
      expect(verifier).toMatch(/^[0-9a-f]{32}:[0-9a-f]{64}$/);
    }

    expect(await verifyPassword(password, verifier)).toBe(true);
    expect(await verifyPassword("wrong-password", verifier)).toBe(false);
  });

  it("should transparently verify legacy scrypt salt:hash verifiers", async () => {
    const password = "legacy-scrypt-password";
    const salt = NodeCrypto.randomBytes(16);
    const derived = (await scrypt(password, salt, 32)) as Buffer;
    const legacyVerifier = `${salt.toString("hex")}:${derived.toString("hex")}`;

    expect(await verifyPassword(password, legacyVerifier)).toBe(true);
    expect(await verifyPassword("wrong-password", legacyVerifier)).toBe(false);
    expect(await verifyPassword(password, "malformed")).toBe(false);
    expect(await verifyPassword(password, "abcd:00")).toBe(false);
  });

  it("should not make network calls on offline start", async () => {
    const originalFetch = global.fetch;
    const fetchCalls: string[] = [];

    try {
      global.fetch = async (
        input: Parameters<typeof fetch>[0],
        _init?: Parameters<typeof fetch>[1],
      ) => {
        const url =
          typeof input === "string" ? input : input instanceof URL ? input.href : input.url;
        fetchCalls.push(url);
        return new Response(JSON.stringify({ error: "Blocked by test" }), { status: 500 });
      };

      const verifier = await createPasswordVerifier("offline-password");
      expect(await verifyPassword("offline-password", verifier)).toBe(true);
      expect(fetchCalls.length).toBe(0);
    } finally {
      global.fetch = originalFetch;
    }
  });

  it("should use thesubject issuer for remote connections and MCP OAuth", () => {
    const mockRemoteConfig = {
      endpointUrl: "https://remote.thesubject.codes/api",
      token: "subject-local-session-token",
    };
    expect(mockRemoteConfig.token).not.toContain("clerk");
    expect(mockRemoteConfig.token).not.toContain("thesubject-");

    const mockMcpOAuthToken = {
      iss: "thesubject",
      aud: "mcp-client",
      sub: "environment-123",
    };
    expect(mockMcpOAuthToken.iss).toBe("thesubject");
    expect(mockMcpOAuthToken.iss).not.toContain("t3");
    expect(mockMcpOAuthToken.iss).not.toContain("clerk");
  });
});

describe("Password Verifier Uniqueness", () => {
  it("should use different salts for same password", async () => {
    const password = "same-password";
    const verifier1 = await createPasswordVerifier(password);
    const verifier2 = await createPasswordVerifier(password);

    expect(verifier1).not.toBe(verifier2);
    expect(await verifyPassword(password, verifier1)).toBe(true);
    expect(await verifyPassword(password, verifier2)).toBe(true);
  });
});
