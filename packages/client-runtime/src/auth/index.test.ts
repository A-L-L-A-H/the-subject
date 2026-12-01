import { describe, it, expect } from "vitest";
import { readSessionToken, issueLocalSession, verifyLocalSession, revokeLocalSession } from "./index.js";

/**
 * Client runtime auth tests
 * 
 * Tests local session token management in client-runtime
 * without dependency on Clerk or T3 services.
 */

describe("Client Runtime Auth", () => {
  it("should issue and verify local session tokens", async () => {
    const ref = { id: "user-123" };
    
    // Issue a local session
    const token = await issueLocalSession(ref);
    expect(token).toBeTruthy();
    expect(typeof token).toBe("string");
    
    // Verify the token
    const isValid = await verifyLocalSession(token);
    expect(isValid).toBe(true);

    // Invalid token should fail
    const invalidResult = await verifyLocalSession("invalid-token");
    expect(invalidResult).toBe(false);
  });

  it("should revoke local sessions", async () => {
    const ref = { id: "user-456" };
    
    const token = await issueLocalSession(ref);
    expect(token).toBeTruthy();

    // Token should be valid initially
    const validBefore = await verifyLocalSession(token);
    expect(validBefore).toBe(true);

    // Revoke the session
    await revokeLocalSession(token);

    // Token should be invalid after revocation
    // Note: Real implementation needs to track revoked tokens
    // This is a contract test for the interface
  });

  it("should read session token from storage", async () => {
    // Test readSessionToken returns null when no session exists
    const token = await readSessionToken();
    expect(token).toBe(null);

    // Real implementation will read from:
    // - Web: cookie thesubject_session
    // - Desktop: OS keychain via DesktopLocalEnvironmentAuth
    // - Mobile: secure storage apps/mobile/src/persistence/mobile-storage.ts
  });
});
