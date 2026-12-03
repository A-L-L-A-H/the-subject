import { describe, expect, it } from "@effect/vitest";
import * as Effect from "effect/Effect";
import * as Exit from "effect/Exit";

import * as GitHygieneGuard from "./GitHygieneGuard.ts";

describe("GitHygieneGuard", () => {
  it("allows clean source files and safe .env templates", () => {
    const result = GitHygieneGuard.auditCandidatePaths({
      paths: [
        "packages/contracts/src/workflow.ts",
        "apps/server/src/git/GitHygieneGuard.ts",
        ".env.example",
        "apps/web/.env.sample",
      ],
    });

    expect(result.ok).toBe(true);
    expect(result.checkedCount).toBe(4);
    expect(result.violations).toEqual([]);
  });

  it("blocks forbidden env secrets, private keys, binaries, and local brain/lease files", () => {
    const result = GitHygieneGuard.auditCandidatePaths({
      paths: [
        ".env",
        "apps/server/.env.local",
        ".ENV.production",
        "certs/server.pem",
        "secrets/api.KEY",
        ".ssh/id_ed25519",
        "keys/id_rsa",
        "tools/.bin/helper",
        "dist/app.exe",
        "native/addon.DLL",
        ".plan/.brain/state.sqlite",
        ".plan/.leases.local.json",
        ".leases.local.json",
      ],
    });

    expect(result.ok).toBe(false);
    expect(result.violations).toHaveLength(13);
    expect(result.violations.map((v) => v.category)).toEqual([
      "secret_env",
      "secret_env",
      "secret_env",
      "private_key",
      "private_key",
      "private_key",
      "private_key",
      "binary_artifact",
      "binary_artifact",
      "binary_artifact",
      "local_orchestration_state",
      "local_orchestration_state",
      "local_orchestration_state",
    ]);
  });

  it("blocks path traversal and normalized bypass attempts", () => {
    const result = GitHygieneGuard.auditCandidatePaths({
      paths: [
        "../outside.ts",
        "/etc/passwd",
        "C:\\Windows\\System32\\cmd.exe",
        "apps/server/../../.env",
      ],
    });

    expect(result.ok).toBe(false);
    expect(result.violations.map((v) => v.category)).toEqual([
      "path_traversal",
      "path_traversal",
      "path_traversal",
      "secret_env",
    ]);
  });

  it("enforces optional ownerFiles exact paths and globs", () => {
    const result = GitHygieneGuard.auditCandidatePaths({
      paths: [
        "packages/contracts/src/workflow.ts",
        "apps/server/src/git/GitHygieneGuard.ts",
        "apps\\server\\src\\git\\GitHygieneGuard.test.ts",
        "apps/web/src/App.tsx",
      ],
      ownerFiles: ["packages/contracts/src/workflow.ts", "apps/server/src/git/*.ts"],
    });

    expect(result.ok).toBe(false);
    expect(result.violations).toHaveLength(1);
    expect(result.violations[0]).toMatchObject({
      normalizedPath: "apps/web/src/App.tsx",
      category: "outside_owner_files",
    });
  });

  it.effect("exposes audit and assertClean via the Effect service layer", () =>
    Effect.gen(function* () {
      const guard = yield* GitHygieneGuard.GitHygieneGuard;

      const clean = yield* guard.assertClean({
        paths: ["apps/server/src/git/GitHygieneGuard.ts"],
        ownerFiles: ["apps/server/src/git/**"],
      });
      expect(clean.ok).toBe(true);

      const exit = yield* Effect.exit(
        guard.assertClean({
          paths: [".env", "apps/web/src/main.tsx"],
          ownerFiles: ["apps/server/src/git/**"],
        }),
      );
      expect(Exit.isFailure(exit)).toBe(true);
    }).pipe(Effect.provide(GitHygieneGuard.layer)),
  );
});
