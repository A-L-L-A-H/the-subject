import * as NodeCrypto from "node:crypto";
import * as NodeUtil from "node:util";

const scrypt = NodeUtil.promisify(NodeCrypto.scrypt);

/**
 * Password authentication using scrypt KDF
 * 
 * Format: salt:hash (both hex-encoded)
 * - salt: 16 bytes (32 hex chars)
 * - hash: 32 bytes (64 hex chars) derived via scrypt
 */

export interface SubjectAccount {
  readonly id: string;
  readonly email: string;
  readonly passwordVerifier: string;
  readonly createdAt: Date;
}

export async function createPasswordVerifier(password: string): Promise<string> {
  const salt = NodeCrypto.randomBytes(16);
  const derived = (await scrypt(password, salt, 32)) as Buffer;
  return `${salt.toString("hex")}:${derived.toString("hex")}`;
}

export async function verifyPassword(password: string, verifier: string): Promise<boolean> {
  try {
    const [saltHex, expectedHash] = verifier.split(":");
    if (!saltHex || !expectedHash) return false;

    const salt = Buffer.from(saltHex, "hex");
    const derived = (await scrypt(password, salt, 32)) as Buffer;
    return crypto.timingSafeEqual(derived, Buffer.from(expectedHash, "hex"));
  } catch {
    return false;
  }
}

export function getLocalSessionStore() {
  return {
    active: true,
  };
}
