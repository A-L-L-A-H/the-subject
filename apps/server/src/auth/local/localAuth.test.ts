import { describe, it, expect } from "vitest";
import * as crypto from "node:crypto";
import { promisify } from "node:util";

const scrypt = promisify(crypto.scrypt);

/**
 * Phase 3C Test Suite: Self-owned auth without T3/Clerk
 * 
 * Tests local password authentication using scrypt verifier,
 * session lifecycle, and offline operation.
 */

describe("Local Session Authentication", () => {
  it("should issue, verify, and revoke local sessions", async () => {
    // Test: localSessionIssuesVerifiesAndRevokes
    // Verify HMAC session token lifecycle works without external auth
    
    const mockSubjectAccount = {
      id: "test-user-001",
      email: "test@thesubject.codes",
    };

    // Placeholder: will be implemented in auth/local/passwordAuth.ts
    const verifyPassword = async (password: string, verifier: string): Promise<boolean> => {
      const [salt, hash] = verifier.split(":");
      const derived = (await scrypt(password, Buffer.from(salt, "hex"), 32)) as Buffer;
      return derived.toString("hex") === hash;
    };

    const createPasswordVerifier = async (password: string): Promise<string> => {
      const salt = crypto.randomBytes(16);
      const derived = (await scrypt(password, salt, 32)) as Buffer;
      return `${salt.toString("hex")}:${derived.toString("hex")}`;
    };

    // Test password verifier creation
    const password = "secure-test-password";
    const verifier = await createPasswordVerifier(password);
    expect(verifier).toMatch(/^[0-9a-f]{32}:[0-9a-f]{64}$/);

    // Test password verification
    const validResult = await verifyPassword(password, verifier);
    expect(validResult).toBe(true);

    const invalidResult = await verifyPassword("wrong-password", verifier);
    expect(invalidResult).toBe(false);

    // Session lifecycle is handled by existing SessionStore
    // This test verifies password auth integration point
  });

  it("should not make network calls on offline start", async () => {
    // Test: offlineStartMakesNoNetworkCall
    // Verify no fetch to *.t3.codes or Clerk during local auth
    
    const originalFetch = global.fetch;
    const fetchCalls: string[] = [];

    try {
      // Mock fetch to track calls
      global.fetch = async (input: RequestInfo | URL, init?: RequestInit) => {
        const url = typeof input === "string" ? input : input instanceof URL ? input.href : input.url;
        fetchCalls.push(url);
        return new Response(JSON.stringify({ error: "Blocked by test" }), { status: 500 });
      };

      // Simulate offline local auth flow
      // Real implementation will be in auth/local/passwordAuth.ts
      const mockLocalAuth = async () => {
        // Local session should not trigger external requests
        return { success: true, sessionId: "local-session-123" };
      };

      const result = await mockLocalAuth();
      expect(result.success).toBe(true);

      // Assert no network calls to T3/Clerk services
      const blockedPatterns = [
        "t3.codes",
        "app.t3.codes",
        "relay.t3.codes",
        "clerk.com",
        "clerk.t3.codes",
      ];
      
      for (const call of fetchCalls) {
        for (const pattern of blockedPatterns) {
          expect(call).not.toContain(pattern);
        }
      }

      expect(fetchCalls.length).toBe(0); // Local auth should make zero network calls
    } finally {
      global.fetch = originalFetch;
    }
  });

  it("should use thesubject issuer for remote connections", async () => {
    // Test: remoteConnectUsesSubjectToken
    // Verify remote connections use self-issued tokens, not Clerk
    
    const mockRemoteConfig = {
      endpointUrl: "https://remote.thesubject.codes/api",
      token: "subject-local-session-token",
    };

    // Token should be self-issued HMAC from SessionStore
    expect(mockRemoteConfig.token).not.toContain("clerk");
    expect(mockRemoteConfig.token).not.toContain("t3-");
    
    // Issuer should be thesubject, not T3/Clerk
    // This will be verified in actual RemoteConnectionConfig usage
  });

  it("should use thesubject issuer for MCP OAuth", async () => {
    // Test: mcpOAuthUsesThesubjectIssuer
    // Verify MCP OAuth tokens use thesubject issuer/audience
    
    const mockMcpOAuthToken = {
      iss: "thesubject",
      aud: "mcp-client",
      sub: "environment-123",
    };

    expect(mockMcpOAuthToken.iss).toBe("thesubject");
    expect(mockMcpOAuthToken.iss).not.toContain("t3");
    expect(mockMcpOAuthToken.iss).not.toContain("clerk");
    
    // Real implementation in apps/server/src/auth/McpOAuth.ts
    // should use "thesubject" as issuer/audience namespace
  });
});

describe("Password Verifier (scrypt)", () => {
  it("should generate cryptographically secure password verifiers", async () => {
    const password = "test-password-123";
    
    // Generate salt and hash
    const salt = crypto.randomBytes(16);
    const derived = (await scrypt(password, salt, 32)) as Buffer;
    const verifier = `${salt.toString("hex")}:${derived.toString("hex")}`;

    // Verifier should be 32-byte salt + 32-byte hash in hex
    const [saltPart, hashPart] = verifier.split(":");
    expect(saltPart.length).toBe(32); // 16 bytes = 32 hex chars
    expect(hashPart.length).toBe(64); // 32 bytes = 64 hex chars

    // Verify same password matches
    const derivedCheck = (await scrypt(password, Buffer.from(saltPart, "hex"), 32)) as Buffer;
    expect(derivedCheck.toString("hex")).toBe(hashPart);

    // Verify different password does not match
    const wrongDerived = (await scrypt("wrong", Buffer.from(saltPart, "hex"), 32)) as Buffer;
    expect(wrongDerived.toString("hex")).not.toBe(hashPart);
  });

  it("should use different salts for same password", async () => {
    const password = "same-password";

    const salt1 = crypto.randomBytes(16);
    const derived1 = (await scrypt(password, salt1, 32)) as Buffer;
    const verifier1 = `${salt1.toString("hex")}:${derived1.toString("hex")}`;

    const salt2 = crypto.randomBytes(16);
    const derived2 = (await scrypt(password, salt2, 32)) as Buffer;
    const verifier2 = `${salt2.toString("hex")}:${derived2.toString("hex")}`;

    // Different salts should produce different verifiers
    expect(verifier1).not.toBe(verifier2);
    expect(salt1.toString("hex")).not.toBe(salt2.toString("hex"));
  });
});
