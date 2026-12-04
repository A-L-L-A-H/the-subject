import { assert, describe, it } from "@effect/vitest";
import * as NodeCrypto from "@effect/platform-node/NodeCrypto";
import * as NodeServices from "@effect/platform-node/NodeServices";
import * as SqliteClient from "@thesubject/shared/nodeSqliteClient";
import * as DateTime from "effect/DateTime";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";
import * as Result from "effect/Result";
import { TaskLeaseService, layer as taskLeaseLayer, type LeaseInput } from "./TaskLeaseService.ts";

const agentA = "11111111-1111-4111-8111-111111111111";
const agentB = "22222222-2222-4222-8222-222222222222";

const lease = (taskId: string, agentId: string, ttlSec?: number): LeaseInput => ({
  taskId,
  agentId,
  agentRuntime: "bun",
  sessionId: "session-1",
  ttlSec,
  metadata: { wave: "W1" },
});

const sqliteLayer = SqliteClient.layer({ filename: ":memory:" });
const testLayer = Layer.provide(
  Layer.provide(taskLeaseLayer, sqliteLayer),
  Layer.mergeAll(NodeServices.layer, NodeCrypto.layer),
);

describe("TaskLeaseService", () => {
  it.effect("acquires a lease with default 900s TTL and rejects a concurrent claim", () =>
    Effect.gen(function* () {
      const svc = yield* TaskLeaseService;
      const first = yield* svc.acquire(lease("task-1", agentA));
      assert.equal(first.ttlSec, 900);
      assert.equal(first.status, "active");
      assert.equal(first.agentId, agentA);
      assert.match(first.leaseId, /^[0-9a-f-]{36}$/);
      assert.ok(Date.parse(first.expiresAt) - Date.parse(first.acquiredAt) === 900_000);
      const conflict = yield* Effect.result(svc.acquire(lease("task-1", agentB)));
      assert.equal(Result.isFailure(conflict), true);
    }).pipe(Effect.provide(testLayer)),
  );

  it.effect("renews by owner only and rejects a foreign agent", () =>
    Effect.gen(function* () {
      const svc = yield* TaskLeaseService;
      const acquired = yield* svc.acquire(lease("task-2", agentA, 120));
      const renewed = yield* svc.renew(acquired.leaseId, agentA, 300);
      assert.equal(renewed.ttlSec, 300);
      assert.equal(renewed.status, "renewed");
      assert.ok(renewed.renewedAt);
      const foreign = yield* Effect.result(svc.renew(acquired.leaseId, agentB));
      assert.equal(Result.isFailure(foreign), true);
    }).pipe(Effect.provide(testLayer)),
  );

  it.effect("releases by owner, exposes active leases, and rejects double release", () =>
    Effect.gen(function* () {
      const svc = yield* TaskLeaseService;
      const acquired = yield* svc.acquire(lease("task-3", agentA, 60));
      const active = yield* svc.activeForAgent(agentA);
      assert.equal(active.length, 1);
      assert.equal(active[0]!.leaseId, acquired.leaseId);
      const released = yield* svc.release(acquired.leaseId, agentA);
      assert.equal(released.status, "released");
      assert.ok(released.releasedAt);
      assert.equal((yield* svc.activeForAgent(agentA)).length, 0);
      const again = yield* Effect.result(svc.release(acquired.leaseId, agentA));
      assert.equal(Result.isFailure(again), true);
    }).pipe(Effect.provide(testLayer)),
  );

  it.effect("reaps expired active and renewed leases at a given time", () =>
    Effect.gen(function* () {
      const svc = yield* TaskLeaseService;
      const a = yield* svc.acquire(lease("task-4", agentA, 60));
      const b = yield* svc.acquire(lease("task-5", agentB, 60));
      yield* svc.renew(b.leaseId, agentB, 60);
      const future = DateTime.add(yield* DateTime.now, { hours: 2 });
      const count = yield* svc.reap(future);
      assert.equal(count, 2);
      assert.equal((yield* svc.get(a.leaseId))?.status, "expired");
      assert.equal((yield* svc.get(b.leaseId))?.status, "expired");
    }).pipe(Effect.provide(testLayer)),
  );

  it.effect("typed errors carry operation and reason", () =>
    Effect.gen(function* () {
      const svc = yield* TaskLeaseService;
      const bad = yield* Effect.result(svc.acquire(lease("task-6", agentA, 5)));
      assert.equal(Result.isFailure(bad), true);
      if (Result.isFailure(bad)) {
        assert.equal(bad.failure._tag, "TaskLeaseError");
        assert.equal(bad.failure.operation, "ttl");
      }
    }).pipe(Effect.provide(testLayer)),
  );
});
