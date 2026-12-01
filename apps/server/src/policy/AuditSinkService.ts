import {
  AUDIT_QUERY_MAX_LIMIT,
  AuditChainEntry,
  type AuditQueryInput,
  type AuditQueryResult,
  type AuditVerifyResult,
  type PolicyDecision,
  type PolicyRiskTier,
} from "@thesubject/contracts";
import * as Context from "effect/Context";
import * as Digest from "effect/crypto/Digest";
import * as DateTime from "effect/DateTime";
import * as Effect from "effect/Effect";
import * as FileSystem from "effect/FileSystem";
import * as Hex from "effect/encoding/Hex";
import * as Layer from "effect/Layer";
import * as Path from "effect/Path";
import * as Result from "effect/Result";
import * as Schema from "effect/Schema";
import * as Semaphore from "effect/Semaphore";
import * as SqlClient from "effect/sql/SqlClient";
import * as SqlError from "effect/sql/SqlError";

import * as ServerConfig from "../config.ts";

const GENESIS_PREV_HASH = "0".repeat(64);
const encoder = new TextEncoder();

export class AuditSinkError extends Schema.TaggedError<AuditSinkError>()("AuditSinkError", {
  operation: Schema.String,
  detail: Schema.String,
}) {
  override get message(): string {
    return `Audit sink ${this.operation} failed: ${this.detail}`;
  }
}

export interface AppendAuditInput {
  readonly actorId: string;
  readonly threadId?: string | null;
  readonly toolKind: string;
  readonly decision: PolicyDecision;
  readonly riskTier: PolicyRiskTier;
  readonly target: string;
}

const SECRET_PATTERNS: ReadonlyArray<RegExp> = [
  /-----BEGIN [A-Z ]*PRIVATE KEY-----[\s\S]*?-----END [A-Z ]*PRIVATE KEY-----/g,
  /\bBearer\s+[A-Za-z0-9._-]{12,}/gi,
  /\bsk-[A-Za-z0-9_-]{12,}\b/g,
  /\bgh[pousr]_[A-Za-z0-9]{16,}\b/g,
  /((?:api[_-]?key|token|secret|password)\s*[:=]\s*)(?:"[^"]*"|'[^']*'|[^\s,;]+)/gi,
];

function redactAuditText(input: string): string {
  let out = input;
  for (let i = 0; i < SECRET_PATTERNS.length; i++) {
    const pattern = SECRET_PATTERNS[i]!;
    out =
      i === SECRET_PATTERNS.length - 1
        ? out.replace(pattern, "$1[REDACTED]")
        : out.replace(pattern, "[REDACTED]");
  }
  return out;
}

const AuditEntryBodySchema = Schema.Struct({
  seq: AuditChainEntry.fields.seq,
  timestampIso: AuditChainEntry.fields.timestampIso,
  actorId: AuditChainEntry.fields.actorId,
  threadId: AuditChainEntry.fields.threadId,
  toolKind: AuditChainEntry.fields.toolKind,
  decision: AuditChainEntry.fields.decision,
  riskTier: AuditChainEntry.fields.riskTier,
  redactedTarget: AuditChainEntry.fields.redactedTarget,
  prevSha256: AuditChainEntry.fields.prevSha256,
});

const encodeCanonicalPayload = Schema.encodeEffect(Schema.fromJsonString(AuditEntryBodySchema));
const encodeFullEntryJson = Schema.encodeEffect(Schema.fromJsonString(AuditChainEntry));
const decodeFullEntryJson = Schema.decodeUnknownEffect(Schema.fromJsonString(AuditChainEntry));

const sha256Hex = (digestService: Digest.Digest["Service"], input: string) =>
  digestService.digest(Digest.sha256, encoder.encode(input)).pipe(Effect.map(Hex.encode));

export class AuditSinkService extends Context.Service<
  AuditSinkService,
  {
    readonly append: (input: AppendAuditInput) => Effect.Effect<AuditChainEntry, AuditSinkError>;
    readonly verifyChain: () => Effect.Effect<AuditVerifyResult, AuditSinkError>;
    readonly query: (input?: AuditQueryInput) => Effect.Effect<AuditQueryResult, AuditSinkError>;
  }
>()("thesubject/policy/AuditSinkService") {}

const make = Effect.gen(function* () {
  const config = yield* ServerConfig.ServerConfig;
  const fs = yield* FileSystem.FileSystem;
  const path = yield* Path.Path;
  const sql = yield* SqlClient.SqlClient;
  const digestService = yield* Digest.Digest;
  const mutex = yield* Semaphore.make(1);

  const auditDir = path.join(config.stateDir, "audit");

  const listAuditFiles = Effect.gen(function* () {
    if (!(yield* fs.exists(auditDir))) return [] as ReadonlyArray<string>;
    const names = yield* fs.readDirectory(auditDir);
    return names
      .filter((name) => /^\d{4}-\d{2}\.jsonl$/.test(name))
      .sort()
      .map((name) => path.join(auditDir, name));
  }).pipe(
    Effect.mapError(
      (cause) => new AuditSinkError({ operation: "listFiles", detail: String(cause) }),
    ),
  );

  const readLastEntry = Effect.gen(function* () {
    const files = yield* listAuditFiles;
    for (let i = files.length - 1; i >= 0; i--) {
      const content = yield* fs
        .readFileString(files[i]!)
        .pipe(
          Effect.mapError(
            (cause) => new AuditSinkError({ operation: "readTail", detail: String(cause) }),
          ),
        );
      const lines = content
        .split(/\r?\n/)
        .map((line) => line.trim())
        .filter((line) => line.length > 0);
      if (lines.length === 0) continue;
      return yield* decodeFullEntryJson(lines[lines.length - 1]!).pipe(
        Effect.mapError(
          (cause) => new AuditSinkError({ operation: "parseTail", detail: String(cause) }),
        ),
      );
    }
    return null;
  });

  const append = Effect.fn("AuditSinkService.append")(function* (input: AppendAuditInput) {
    return yield* mutex.withPermit(
      Effect.gen(function* () {
        yield* fs
          .makeDirectory(auditDir, { recursive: true })
          .pipe(
            Effect.mapError(
              (cause) => new AuditSinkError({ operation: "mkdir", detail: String(cause) }),
            ),
          );

        const tail = yield* readLastEntry;
        const seq = tail === null ? 1 : tail.seq + 1;
        const prevSha256 = tail === null ? GENESIS_PREV_HASH : tail.entrySha256;
        const timestampIso = DateTime.formatIso(yield* DateTime.now);
        const segmentName = `${timestampIso.slice(0, 7)}.jsonl`;
        const segmentPath = path.join(auditDir, segmentName);
        const redactedTarget = redactAuditText(input.target);
        const threadId = input.threadId ?? null;

        const baseEntry = {
          seq,
          timestampIso,
          actorId: input.actorId,
          threadId,
          toolKind: input.toolKind,
          decision: input.decision,
          riskTier: input.riskTier,
          redactedTarget,
          prevSha256,
        };
        const canonical = yield* encodeCanonicalPayload(baseEntry).pipe(
          Effect.mapError(
            (cause) => new AuditSinkError({ operation: "encodeCanonical", detail: String(cause) }),
          ),
        );
        const entrySha256 = yield* sha256Hex(digestService, canonical).pipe(
          Effect.mapError(
            (cause) => new AuditSinkError({ operation: "hash", detail: String(cause) }),
          ),
        );
        const entry: AuditChainEntry = { ...baseEntry, entrySha256 };
        const serializedLine = yield* encodeFullEntryJson(entry).pipe(
          Effect.mapError(
            (cause) => new AuditSinkError({ operation: "encodeLine", detail: String(cause) }),
          ),
        );
        const line = `${serializedLine}\n`;

        const existing = (yield* fs
          .exists(segmentPath)
          .pipe(
            Effect.mapError(
              (cause) => new AuditSinkError({ operation: "stat", detail: String(cause) }),
            ),
          ))
          ? yield* fs
              .readFileString(segmentPath)
              .pipe(
                Effect.mapError(
                  (cause) => new AuditSinkError({ operation: "read", detail: String(cause) }),
                ),
              )
          : "";

        yield* fs
          .writeFileString(segmentPath, existing + line)
          .pipe(
            Effect.mapError(
              (cause) => new AuditSinkError({ operation: "write", detail: String(cause) }),
            ),
          );

        yield* sql`
          INSERT INTO audit_index (
            seq, timestamp_iso, actor_id, thread_id, tool_kind, decision, risk_tier,
            entry_sha256, prev_sha256, redacted_target
          ) VALUES (
            ${entry.seq},
            ${entry.timestampIso},
            ${entry.actorId},
            ${entry.threadId},
            ${entry.toolKind},
            ${entry.decision},
            ${entry.riskTier},
            ${entry.entrySha256},
            ${entry.prevSha256},
            ${entry.redactedTarget}
          )
        `.pipe(
          Effect.mapError(
            (cause: SqlError.SqlError) =>
              new AuditSinkError({ operation: "indexInsert", detail: String(cause) }),
          ),
        );

        return entry;
      }),
    );
  });

  const verifyChain = Effect.fn("AuditSinkService.verifyChain")(function* () {
    return yield* mutex.withPermit(
      Effect.gen(function* () {
        const files = yield* listAuditFiles;
        let expectedSeq = 1;
        let expectedPrev = GENESIS_PREV_HASH;
        let checkedCount = 0;

        for (const file of files) {
          const content = yield* fs
            .readFileString(file)
            .pipe(
              Effect.mapError(
                (cause) => new AuditSinkError({ operation: "verifyRead", detail: String(cause) }),
              ),
            );
          const lines = content
            .split(/\r?\n/)
            .map((line) => line.trim())
            .filter((line) => line.length > 0);
          for (const line of lines) {
            const decoded = yield* decodeFullEntryJson(line).pipe(Effect.result);
            if (Result.isFailure(decoded)) {
              return {
                valid: false,
                checkedCount,
                brokenAtSeq: expectedSeq,
                reason: "Malformed JSONL audit record.",
              } satisfies AuditVerifyResult;
            }
            const parsed = decoded.success;
            if (parsed.seq !== expectedSeq) {
              return {
                valid: false,
                checkedCount,
                brokenAtSeq: parsed.seq > 0 ? parsed.seq : expectedSeq,
                reason: `Expected sequence ${expectedSeq}, found ${parsed.seq}.`,
              } satisfies AuditVerifyResult;
            }
            if (parsed.prevSha256 !== expectedPrev) {
              return {
                valid: false,
                checkedCount,
                brokenAtSeq: parsed.seq,
                reason: `Broken prevSha256 link at sequence ${parsed.seq}.`,
              } satisfies AuditVerifyResult;
            }
            const canonical = yield* encodeCanonicalPayload({
              seq: parsed.seq,
              timestampIso: parsed.timestampIso,
              actorId: parsed.actorId,
              threadId: parsed.threadId,
              toolKind: parsed.toolKind,
              decision: parsed.decision,
              riskTier: parsed.riskTier,
              redactedTarget: parsed.redactedTarget,
              prevSha256: parsed.prevSha256,
            }).pipe(
              Effect.mapError(
                (cause) => new AuditSinkError({ operation: "verifyEncode", detail: String(cause) }),
              ),
            );
            const recomputed = yield* sha256Hex(digestService, canonical).pipe(
              Effect.mapError(
                (cause) => new AuditSinkError({ operation: "verifyHash", detail: String(cause) }),
              ),
            );
            if (recomputed !== parsed.entrySha256) {
              return {
                valid: false,
                checkedCount,
                brokenAtSeq: parsed.seq,
                reason: `Checksum mismatch at sequence ${parsed.seq}.`,
              } satisfies AuditVerifyResult;
            }
            expectedSeq++;
            expectedPrev = parsed.entrySha256;
            checkedCount++;
          }
        }

        return {
          valid: true,
          checkedCount,
          brokenAtSeq: null,
          reason: null,
        } satisfies AuditVerifyResult;
      }),
    );
  });

  const query = Effect.fn("AuditSinkService.query")(function* (input: AuditQueryInput = {}) {
    const limit = Math.min(Math.max(input.limit ?? 50, 1), AUDIT_QUERY_MAX_LIMIT);
    const offset = Math.max(input.offset ?? 0, 0);

    const conditions: Array<string> = [];
    const params: Array<string | number> = [];
    if (input.threadId !== undefined) {
      conditions.push("thread_id = ?");
      params.push(input.threadId);
    }
    if (input.decision !== undefined) {
      conditions.push("decision = ?");
      params.push(input.decision);
    }
    if (input.riskTier !== undefined) {
      conditions.push("risk_tier = ?");
      params.push(input.riskTier);
    }
    const whereClause = conditions.length > 0 ? `WHERE ${conditions.join(" AND ")}` : "";

    const totalRows = yield* sql
      .unsafe<{ readonly total: number }>(
        `SELECT COUNT(*) AS total FROM audit_index ${whereClause}`,
        params,
      )
      .pipe(
        Effect.mapError(
          (cause) => new AuditSinkError({ operation: "queryCount", detail: String(cause) }),
        ),
      );
    const rows = yield* sql
      .unsafe<{
        readonly seq: number;
        readonly timestamp_iso: string;
        readonly actor_id: string;
        readonly thread_id: string | null;
        readonly tool_kind: string;
        readonly decision: PolicyDecision;
        readonly risk_tier: PolicyRiskTier;
        readonly entry_sha256: string;
        readonly prev_sha256: string;
        readonly redacted_target: string;
      }>(
        `SELECT seq, timestamp_iso, actor_id, thread_id, tool_kind, decision, risk_tier, entry_sha256, prev_sha256, redacted_target
         FROM audit_index ${whereClause}
         ORDER BY seq DESC
         LIMIT ? OFFSET ?`,
        [...params, limit, offset],
      )
      .pipe(
        Effect.mapError(
          (cause) => new AuditSinkError({ operation: "queryRows", detail: String(cause) }),
        ),
      );

    return {
      entries: rows.map((row) => ({
        seq: row.seq,
        timestampIso: row.timestamp_iso,
        actorId: row.actor_id,
        threadId: row.thread_id,
        toolKind: row.tool_kind,
        decision: row.decision,
        riskTier: row.risk_tier,
        redactedTarget: row.redacted_target,
        prevSha256: row.prev_sha256,
        entrySha256: row.entry_sha256,
      })),
      total: Number(totalRows[0]?.total ?? 0),
    } satisfies AuditQueryResult;
  });

  return AuditSinkService.of({ append, verifyChain, query });
});

export const layer = Layer.effect(AuditSinkService, make);
