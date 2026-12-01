import { describe, expect, it } from "vite-plus/test";
import { createIntelligenceRegistry } from "./index.ts";

describe("@thesubject/intelligence", () => {
  it("registers and routes local AI runtimes according to fallback policy", () => {
    const registry = createIntelligenceRegistry();
    expect(
      registry.selectRuntime({ preferLocal: true, locality: "local", fallbackOrder: ["ollama"] }),
    ).toBeNull();

    registry.registerRuntime({
      id: "ollama-qwen",
      provider: "ollama",
      modelId: "qwen2.5-coder:7b",
      endpointUrl: "http://127.0.0.1:11434",
      supportsStreaming: true,
      contextWindow: 32768,
    });
    registry.registerRuntime({
      id: "llama-cpp",
      provider: "llama.cpp",
      modelId: "local-gguf",
      endpointUrl: "http://127.0.0.1:8080",
      supportsStreaming: true,
      contextWindow: 16384,
    });

    const decision = registry.selectRuntime({
      preferLocal: true,
      locality: "local",
      fallbackOrder: ["llama-cpp", "ollama-qwen"],
    });
    expect(decision?.runtimeId).toBe("llama-cpp");
    expect(registry.listRuntimes()).toHaveLength(2);
  });

  it("indexes and queries provenance-backed knowledge records", () => {
    const registry = createIntelligenceRegistry();
    registry.upsertKnowledge({
      id: "k-1",
      corpusId: "moonwitness-core",
      title: "Self-Hosted Session Store",
      summary: "Uses scrypt and HMAC verification offline.",
      tags: ["auth", "self-host"],
      provenance: [
        {
          sourceId: "repo",
          uri: "apps/server/src/auth/local/sessionStore.ts",
          capturedAtIso: "2026-12-01T00:00:00Z",
        },
      ],
    });

    expect(registry.queryKnowledge("scrypt")).toHaveLength(1);
    expect(registry.queryKnowledge("nonexistent")).toHaveLength(0);
  });
});
