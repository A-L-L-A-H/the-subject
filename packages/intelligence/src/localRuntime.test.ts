import { describe, expect, it } from "vite-plus/test";
import {
  createLoopbackLocalAiRuntime,
  LocalAiRuntimeConfigError,
} from "./localRuntime.ts";

describe("createLoopbackLocalAiRuntime", () => {
  it("builds a local runtime contract from a credential-free loopback endpoint", () => {
    const { runtime } = createLoopbackLocalAiRuntime({
      id: "ollama",
      provider: "ollama",
      modelId: "llama3.2",
      endpointUrl: "http://127.0.0.1:11434",
      contextWindow: 8192,
    });
    expect(runtime.locality).toBe("local");
    expect(runtime.endpointUrl).toBe("http://127.0.0.1:11434/");
    expect(runtime.supportsStreaming).toBe(false);
  });

  it("rejects remote, credentialed, and non-http endpoints fail-closed", () => {
    expect(() =>
      createLoopbackLocalAiRuntime({
        id: "cloud",
        provider: "cloud",
        modelId: "m",
        endpointUrl: "https://api.example.com/v1",
        contextWindow: 1024,
      }),
    ).toThrow(LocalAiRuntimeConfigError);

    expect(() =>
      createLoopbackLocalAiRuntime({
        id: "cred",
        provider: "p",
        modelId: "m",
        endpointUrl: "http://user:pass@127.0.0.1:11434",
        contextWindow: 1024,
      }),
    ).toThrow(LocalAiRuntimeConfigError);

    expect(() =>
      createLoopbackLocalAiRuntime({
        id: "query",
        provider: "p",
        modelId: "m",
        endpointUrl: "http://127.0.0.1:11434?x=1",
        contextWindow: 1024,
      }),
    ).toThrow(LocalAiRuntimeConfigError);
  });

  it("rejects timeout values outside the sanctioned window", () => {
    expect(() =>
      createLoopbackLocalAiRuntime({
        id: "t",
        provider: "p",
        modelId: "m",
        endpointUrl: "http://localhost:8080",
        contextWindow: 1024,
        timeoutMs: 10,
      }),
    ).toThrow(LocalAiRuntimeConfigError);

    expect(() =>
      createLoopbackLocalAiRuntime({
        id: "t",
        provider: "p",
        modelId: "m",
        endpointUrl: "http://localhost:8080",
        contextWindow: 1024,
        timeoutMs: 999_999,
      }),
    ).toThrow(LocalAiRuntimeConfigError);
  });

  it("probeHealth reports unhealthy on unreachable loopback endpoints without throwing", async () => {
    const { probeHealth } = createLoopbackLocalAiRuntime({
      id: "dead",
      provider: "p",
      modelId: "m",
      endpointUrl: "http://127.0.0.1:9",
      contextWindow: 1024,
      timeoutMs: 500,
    });
    const status = await probeHealth();
    expect(status.healthy).toBe(false);
  });
});
