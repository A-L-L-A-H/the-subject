import { describe, expect, it } from "vite-plus/test";
import {
  INTELLIGENCE_SNAPSHOT_VERSION,
  createHybridIntelligenceRouter,
  isAirgapAllowedRuntime,
  isLocalRuntime,
  isLoopbackEndpoint,
  parseIntelligenceSnapshot,
  serializeIntelligenceSnapshot,
  type KnowledgeRecord,
  type LocalAiRuntimeContract,
} from "./index.ts";

const LOCAL_OLLAMA: LocalAiRuntimeContract = {
  id: "local-ollama",
  provider: "ollama",
  modelId: "qwen2.5-coder:7b",
  endpointUrl: "http://127.0.0.1:11434",
  supportsStreaming: true,
  contextWindow: 32768,
};

const LOCAL_HOST_LLAMA: LocalAiRuntimeContract = {
  id: "localhost-llama",
  provider: "llama.cpp",
  modelId: "qwen2.5-coder:3b",
  endpointUrl: "http://localhost:8080/v1",
  supportsStreaming: true,
  contextWindow: 16384,
};

const LOCAL_IPV6_RUNTIME: LocalAiRuntimeContract = {
  id: "ipv6-vllm",
  provider: "vllm",
  modelId: "deepseek-r1:7b",
  endpointUrl: "http://[::1]:8000/v1",
  supportsStreaming: true,
  contextWindow: 65536,
};

const LOCAL_ADAPTER_RUNTIME: LocalAiRuntimeContract = {
  id: "embedded-mlx",
  provider: "mlx",
  modelId: "qwen-mlx-4bit",
  endpointUrl: "local://mlx/qwen-4bit",
  supportsStreaming: true,
  contextWindow: 32768,
  locality: "local",
};

const REMOTE_ANTHROPIC: LocalAiRuntimeContract = {
  id: "remote-anthropic",
  provider: "anthropic",
  modelId: "claude-haiku",
  endpointUrl: "https://api.anthropic.com/v1",
  supportsStreaming: true,
  contextWindow: 200000,
};

const REMOTE_LAN_NODE: LocalAiRuntimeContract = {
  id: "lan-gpu",
  provider: "ollama",
  modelId: "llama3.3:70b",
  endpointUrl: "http://192.168.1.42:11434",
  supportsStreaming: true,
  contextWindow: 131072,
};

const SAMPLE_KNOWLEDGE: KnowledgeRecord = {
  id: "k-router-1",
  corpusId: "moonwitness-core",
  title: "Hybrid Routing Policy",
  summary: "Routes auxiliary turns to healthy loopback runtimes before cloud fallback.",
  tags: ["routing", "local-first"],
  provenance: [
    {
      sourceId: "repo",
      uri: "packages/intelligence/src/router.ts",
      locator: "L1-L100",
      capturedAtIso: "2026-12-01T12:00:00Z",
    },
  ],
};

describe("createHybridIntelligenceRouter", () => {
  it("classifies loopback endpoints and explicit local adapters accurately", () => {
    expect(isLoopbackEndpoint("http://127.0.0.1:11434")).toBe(true);
    expect(isLoopbackEndpoint("http://localhost:8080")).toBe(true);
    expect(isLoopbackEndpoint("http://[::1]:8000")).toBe(true);
    expect(isLoopbackEndpoint("http://127.0.2.1:9000")).toBe(true);
    expect(isLoopbackEndpoint("https://api.anthropic.com/v1")).toBe(false);
    expect(isLoopbackEndpoint("http://192.168.1.42:11434")).toBe(false);
    expect(isLoopbackEndpoint("not-a-url")).toBe(false);

    expect(isLocalRuntime(LOCAL_OLLAMA)).toBe(true);
    expect(isLocalRuntime(LOCAL_HOST_LLAMA)).toBe(true);
    expect(isLocalRuntime(LOCAL_IPV6_RUNTIME)).toBe(true);
    expect(isLocalRuntime(LOCAL_ADAPTER_RUNTIME)).toBe(true);
    expect(isLocalRuntime(REMOTE_ANTHROPIC)).toBe(false);
    expect(isLocalRuntime(REMOTE_LAN_NODE)).toBe(false);

    expect(
      isAirgapAllowedRuntime({
        ...REMOTE_LAN_NODE,
        locality: "local",
      }),
    ).toBe(false);
    expect(
      isAirgapAllowedRuntime({
        ...LOCAL_OLLAMA,
        locality: "remote",
      }),
    ).toBe(false);
  });

  it("routes auxiliary turns locally when a healthy local runtime meets latency policy", () => {
    const router = createHybridIntelligenceRouter();
    router.registerRuntime(REMOTE_ANTHROPIC);
    router.registerRuntime(LOCAL_IPV6_RUNTIME);
    router.registerRuntime(LOCAL_ADAPTER_RUNTIME);

    const decision = router.selectRuntime({
      preferLocal: true,
      locality: "hybrid",
      turnKind: "auxiliary",
      fallbackOrder: ["remote-anthropic", "ipv6-vllm"],
      maxLatencyMs: 250,
      runtimeHealth: {
        "remote-anthropic": { healthy: true, latencyMs: 120 },
        "ipv6-vllm": { healthy: true, latencyMs: 45 },
      },
    });

    expect(decision).toEqual({
      runtimeId: "ipv6-vllm",
      locality: "local",
      reason: "routed auxiliary turn to healthy local runtime",
      latencyMs: 45,
    });

    const adapterDecision = router.selectRuntime({
      preferLocal: true,
      locality: "hybrid",
      turnKind: "auxiliary",
      fallbackOrder: ["remote-anthropic"],
      runtimeHealth: {
        "ipv6-vllm": { healthy: false },
      },
    });
    expect(adapterDecision?.runtimeId).toBe("embedded-mlx");
    expect(adapterDecision?.locality).toBe("local");
  });

  it("enforces fail-closed airgapped isolation even when remote runtimes are in fallbackOrder", () => {
    const router = createHybridIntelligenceRouter();
    router.registerRuntime(REMOTE_ANTHROPIC);
    router.registerRuntime(REMOTE_LAN_NODE);

    const blockedByFlag = router.selectRuntime({
      preferLocal: true,
      locality: "hybrid",
      airgapped: true,
      fallbackOrder: ["remote-anthropic", "lan-gpu"],
    });
    expect(blockedByFlag).toBeNull();

    const blockedByMode = router.selectRuntime({
      preferLocal: false,
      locality: "remote",
      routingMode: "airgapped",
      fallbackOrder: ["remote-anthropic", "lan-gpu"],
    });
    expect(blockedByMode).toBeNull();

    // Spoofed locality: "local" on a non-loopback endpoint or locality: "remote" on loopback must still fail closed.
    router.registerRuntime({ ...REMOTE_LAN_NODE, id: "spoofed-lan", locality: "local" });
    router.registerRuntime({ ...LOCAL_OLLAMA, id: "tunnel-remote", locality: "remote" });
    expect(
      router.selectRuntime({
        preferLocal: true,
        locality: "local",
        airgapped: true,
        fallbackOrder: ["spoofed-lan", "tunnel-remote", "remote-anthropic"],
      }),
    ).toBeNull();

    router.registerRuntime(LOCAL_HOST_LLAMA);
    const loopbackDecision = router.selectRuntime({
      preferLocal: false,
      locality: "remote",
      routingMode: "airgapped",
      fallbackOrder: ["remote-anthropic", "localhost-llama"],
    });
    expect(loopbackDecision).toEqual({
      runtimeId: "localhost-llama",
      locality: "local",
      reason: "selected loopback runtime under airgapped isolation",
      airgapped: true,
      fallbackUsed: true,
    });
  });

  it("falls back to remote runtime when local runtimes exceed maxLatencyMs", () => {
    const router = createHybridIntelligenceRouter();
    router.registerRuntime(LOCAL_OLLAMA);
    router.registerRuntime(REMOTE_ANTHROPIC);

    router.setRuntimeHealth("local-ollama", { healthy: true, latencyMs: 650 });
    router.setRuntimeHealth("remote-anthropic", { healthy: true, latencyMs: 140 });

    const fallbackDecision = router.selectRuntime({
      preferLocal: true,
      locality: "hybrid",
      fallbackOrder: ["local-ollama", "remote-anthropic"],
      maxLatencyMs: 250,
    });

    expect(fallbackDecision).toEqual({
      runtimeId: "remote-anthropic",
      locality: "remote",
      reason:
        "fell back to remote runtime after local runtimes were unavailable or exceeded maxLatencyMs",
      fallbackUsed: true,
      latencyMs: 140,
    });

    // Per-policy runtimeHealth overrides stored health and can gate out slow remote runtimes too.
    const strictReject = router.selectRuntime({
      preferLocal: true,
      locality: "hybrid",
      fallbackOrder: ["local-ollama", "remote-anthropic"],
      maxLatencyMs: 100,
      runtimeHealth: {
        "local-ollama": { healthy: true, latencyMs: 180 },
        "remote-anthropic": { healthy: true, latencyMs: 140 },
      },
    });
    expect(strictReject).toBeNull();
  });

  it("exports deterministic JSON snapshots and restores full state via importSnapshot", () => {
    const routerA = createHybridIntelligenceRouter();
    routerA.registerRuntime(REMOTE_ANTHROPIC);
    routerA.registerRuntime(LOCAL_OLLAMA);
    routerA.upsertKnowledge(SAMPLE_KNOWLEDGE);
    routerA.upsertKnowledge({
      ...SAMPLE_KNOWLEDGE,
      id: "k-router-0",
      title: "Airgap Guarantee",
      summary: "Blocks remote endpoints when airgapped isolation is enabled.",
    });
    routerA.upsertCorpusDocument({
      id: "doc-1",
      corpusId: "moonwitness-core",
      path: "packages/intelligence/src/router.ts",
      contentHash: "sha256:abc123",
      byteLength: 4096,
    });
    routerA.setRuntimeHealth("local-ollama", { healthy: true, latencyMs: 32 });
    routerA.setPolicy({
      preferLocal: true,
      locality: "hybrid",
      fallbackOrder: ["local-ollama", "remote-anthropic"],
      maxLatencyMs: 200,
      airgapped: false,
      routingMode: "local-first",
      turnKind: "auxiliary",
    });

    const routerB = createHybridIntelligenceRouter();
    routerB.registerRuntime(LOCAL_OLLAMA);
    routerB.registerRuntime(REMOTE_ANTHROPIC);
    routerB.upsertKnowledge({
      ...SAMPLE_KNOWLEDGE,
      id: "k-router-0",
      title: "Airgap Guarantee",
      summary: "Blocks remote endpoints when airgapped isolation is enabled.",
    });
    routerB.upsertKnowledge(SAMPLE_KNOWLEDGE);
    routerB.upsertCorpusDocument({
      id: "doc-1",
      corpusId: "moonwitness-core",
      path: "packages/intelligence/src/router.ts",
      contentHash: "sha256:abc123",
      byteLength: 4096,
    });
    routerB.setRuntimeHealth("local-ollama", { healthy: true, latencyMs: 32 });
    routerB.setPolicy({
      turnKind: "auxiliary",
      routingMode: "local-first",
      airgapped: false,
      maxLatencyMs: 200,
      fallbackOrder: ["local-ollama", "remote-anthropic"],
      locality: "hybrid",
      preferLocal: true,
    });

    const snapshotA = routerA.exportSnapshot();
    const snapshotB = routerB.exportSnapshot();
    expect(snapshotA).toBe(snapshotB);

    const parsed = parseIntelligenceSnapshot(snapshotA);
    expect(parsed.version).toBe(INTELLIGENCE_SNAPSHOT_VERSION);
    expect(serializeIntelligenceSnapshot(parsed)).toBe(snapshotA);

    const restored = createHybridIntelligenceRouter();
    restored.importSnapshot(snapshotA);

    expect(restored.exportSnapshot()).toBe(snapshotA);
    expect(restored.getPolicy()).toEqual(routerA.getPolicy());
    expect(restored.listRuntimes()).toHaveLength(2);
    expect(restored.queryKnowledge("loopback")).toHaveLength(1);
    expect(restored.listCorpusDocuments("moonwitness-core")).toHaveLength(1);
    expect(restored.selectRuntime()).toEqual({
      runtimeId: "local-ollama",
      locality: "local",
      reason: "routed auxiliary turn to healthy local runtime",
      latencyMs: 32,
    });

    const hydratedFromOptions = createHybridIntelligenceRouter({ snapshot: snapshotA });
    expect(hydratedFromOptions.exportSnapshot()).toBe(snapshotA);
  });

  it("rejects corrupted snapshots without mutating existing router state", () => {
    const router = createHybridIntelligenceRouter();
    router.registerRuntime(LOCAL_OLLAMA);
    router.upsertKnowledge(SAMPLE_KNOWLEDGE);
    const before = router.exportSnapshot();

    expect(() => router.importSnapshot("{invalid-json")).toThrow();
    expect(() => router.importSnapshot(JSON.stringify({ version: 99 }))).toThrow();
    expect(() =>
      router.importSnapshot(
        JSON.stringify({
          version: 1,
          policy: { preferLocal: true, locality: "invalid", fallbackOrder: [] },
          runtimes: [],
          knowledge: [],
        }),
      ),
    ).toThrow();

    expect(router.exportSnapshot()).toBe(before);
  });

  it("executes research queries with corpus filtering and routing decisions", () => {
    const router = createHybridIntelligenceRouter();
    router.registerRuntime(LOCAL_OLLAMA);
    router.upsertKnowledge(SAMPLE_KNOWLEDGE);
    router.upsertKnowledge({
      ...SAMPLE_KNOWLEDGE,
      id: "k-other",
      corpusId: "other-corpus",
      title: "Other Hybrid Routing Note",
    });
    router.upsertCorpusDocument({
      id: "doc-mw",
      corpusId: "moonwitness-core",
      path: "docs/product/PRODUCT_PRIORITIZATION.md",
      contentHash: "sha256:def456",
      byteLength: 2048,
    });

    const result = router.queryResearch({
      query: "hybrid",
      corpusIds: ["moonwitness-core"],
      limit: 5,
      policy: {
        preferLocal: true,
        locality: "hybrid",
        fallbackOrder: ["local-ollama"],
        airgapped: true,
      },
    });

    expect(result.decision?.runtimeId).toBe("local-ollama");
    expect(result.decision?.airgapped).toBe(true);
    expect(result.records.map((record) => record.id)).toEqual(["k-router-1"]);
    expect(result.documents.map((doc) => doc.id)).toEqual(["doc-mw"]);
  });
});
