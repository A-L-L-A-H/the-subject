// @effect-diagnostics nodeBuiltinImport:off -- Password scrypt and timingSafeEqual are Node crypto boundaries.
import * as NodeCrypto from "node:crypto";
import * as NodeUtil from "node:util";

const scrypt = NodeUtil.promisify(NodeCrypto.scrypt);

type BunPasswordApi = {
  readonly hash: (
    password: string,
    options?: {
      readonly algorithm: "argon2id" | "argon2d" | "argon2i" | "bcrypt";
      readonly memoryCost?: number;
      readonly timeCost?: number;
    },
  ) => Promise<string>;
  readonly verify: (password: string, hash: string) => Promise<boolean>;
};

const readBunPassword = (): BunPasswordApi | undefined =>
  (globalThis as { readonly Bun?: { readonly password?: BunPasswordApi } }).Bun?.password;

/**
 * Password authentication preferring Argon2id under Bun (`Bun.password`) with
 * backward-compatible scrypt (`saltHex:hashHex`) verification & Node/Electron fallback.
 */
export interface SubjectAccount {
  readonly id: string;
  readonly email: string;
  readonly passwordVerifier: string;
  readonly createdAt: Date;
}

export async function createPasswordVerifier(password: string): Promise<string> {
  const bunPassword = readBunPassword();
  if (bunPassword) {
    return await bunPassword.hash(password, {
      algorithm: "argon2id",
      memoryCost: 19_456,
      timeCost: 2,
    });
  }
  const salt = NodeCrypto.randomBytes(16);
  const derived = (await scrypt(password, salt, 32)) as Buffer;
  return `${salt.toString("hex")}:${derived.toString("hex")}`;
}

export async function verifyPassword(password: string, verifier: string): Promise<boolean> {
  try {
    if (verifier.startsWith("$argon2") || verifier.startsWith("$2")) {
      const bunPassword = readBunPassword();
      return bunPassword ? await bunPassword.verify(password, verifier) : false;
    }

    const [saltHex, expectedHash] = verifier.split(":");
    if (!saltHex || !expectedHash) return false;

    const salt = Buffer.from(saltHex, "hex");
    const expected = Buffer.from(expectedHash, "hex");
    if (salt.length === 0 || expected.length === 0) return false;

    const derived = (await scrypt(password, salt, expected.length)) as Buffer;
    return derived.length === expected.length && NodeCrypto.timingSafeEqual(derived, expected);
  } catch {
    return false;
  }
}

export function getLocalSessionStore() {
  return {
    active: true,
  };
}
