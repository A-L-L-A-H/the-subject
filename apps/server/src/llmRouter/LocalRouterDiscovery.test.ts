import { describe, expect, it } from "@effect/vitest";
import * as Effect from "effect/Effect";
import * as HttpClient from "effect/http/HttpClient";
import * as HttpClientError from "effect/http/HttpClientError";
import * as HttpClientResponse from "effect/http/HttpClientResponse";
import * as Layer from "effect/Layer";

import * as LocalRouterDiscovery from "./LocalRouterDiscovery.ts";

const makeFakeClient = (handler: (url: string) => Response | null) =>
  HttpClient.make((request) => {
    const url = request.url;
    const response = handler(url);
    if (response === null) {
      return Effect.fail(
        new HttpClientError.RequestError({
          reason: "Unknown",
          request,
        }),
      );
    }
    return Effect.succeed(HttpClientResponse.fromWeb(response));
  });

const fakeLayer = (handler: (url: string) => Response | null) =>
  Layer.provide(LocalRouterDiscovery.layer, makeFakeClient(handler));

describe("LocalRouterDiscovery", () => {
  it.effect(
    "discovers reachable local routers and reports unreachable ones without failing",
    () => {
      return Effect.gen(function* () {
        const discovery = yield* LocalRouterDiscovery.LocalRouterDiscovery;
        const results = yield* discovery.discover();

        expect(results).toHaveLength(3);
        expect(results[0]).toMatchObject({
          id: "magpie",
          reachable: true,
          models: ["qwen2.5-coder:32b", "llama3.3"],
          statusCode: 200,
        });
        expect(results[1]).toMatchObject({
          id: "ollama",
          reachable: true,
          models: ["deepseek-r1:14b"],
          statusCode: 200,
        });
        expect(results[2]).toMatchObject({
          id: "lm-studio",
          reachable: false,
          models: [],
          errorCategory: "network",
        });
      }).pipe(
        Effect.provide(
          fakeLayer((url) => {
            if (url === "http://127.0.0.1:3425/v1/models") {
              return new Response(
                JSON.stringify({
                  data: [
                    { id: "qwen2.5-coder:32b" },
                    { id: "qwen2.5-coder:32b" },
                    { id: "llama3.3" },
                  ],
                }),
                { status: 200, headers: { "content-type": "application/json" } },
              );
            }
            if (url === "http://127.0.0.1:11434/v1/models") {
              return new Response(JSON.stringify({ models: [{ name: "deepseek-r1:14b" }] }), {
                status: 200,
                headers: { "content-type": "application/json" },
              });
            }
            return null;
          }),
        ),
      );
    },
  );

  it.effect("classifies HTTP error status and invalid JSON payloads cleanly", () => {
    return Effect.gen(function* () {
      const discovery = yield* LocalRouterDiscovery.LocalRouterDiscovery;
      const results = yield* discovery.discover();

      expect(results[0]).toMatchObject({
        reachable: false,
        statusCode: 401,
        errorCategory: "http_status",
      });
      expect(results[1]).toMatchObject({
        reachable: false,
        statusCode: 200,
        errorCategory: "invalid_payload",
      });
      expect(results[2]).toMatchObject({
        reachable: false,
        statusCode: 200,
        errorCategory: "invalid_payload",
      });
    }).pipe(
      Effect.provide(
        fakeLayer((url) => {
          if (url.includes("3425")) {
            return new Response("Unauthorized", { status: 401 });
          }
          if (url.includes("11434")) {
            return new Response("not-json", { status: 200 });
          }
          return new Response(JSON.stringify({ unexpected: true }), { status: 200 });
        }),
      ),
    );
  });

  it.effect("aborts slow endpoints when timeoutMs elapses and classifies as timeout", () => {
    const hangingClient = HttpClient.make(() => Effect.never.pipe(Effect.disconnect));

    return Effect.gen(function* () {
      const discovery = yield* LocalRouterDiscovery.LocalRouterDiscovery;
      const result = yield* discovery.probe(LocalRouterDiscovery.WELL_KNOWN_LOCAL_ROUTERS[0], {
        timeoutMs: 50,
      });

      expect(result.reachable).toBe(false);
      expect(result.errorCategory).toBe("timeout");
      expect(result.models).toEqual([]);
    }).pipe(Effect.provide(Layer.provide(LocalRouterDiscovery.layer, hangingClient)));
  });
});
