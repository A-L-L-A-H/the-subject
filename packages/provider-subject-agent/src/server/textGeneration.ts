import { TextGenerationError } from "@thesubject/contracts";
import { extractMessageText } from "@thesubject/llm-router/types";
import type { ProviderTextGeneration } from "@thesubject/provider-core/server/textGeneration";
import * as TextGenerationOperations from "@thesubject/provider-core/server/textGenerationOperations";
import * as Effect from "effect/Effect";
import * as Schema from "effect/Schema";

import type { SubjectAgentSettings } from "../settings.ts";
import { SubjectAgentRouterPort } from "./routerPort.ts";

const isTextGenerationError = Schema.is(TextGenerationError);

export const makeSubjectAgentTextGeneration = Effect.fn("makeSubjectAgentTextGeneration")(
  function* (
    settings: SubjectAgentSettings,
  ): Effect.fn.Return<ProviderTextGeneration, never, SubjectAgentRouterPort> {
    const router = yield* SubjectAgentRouterPort;

    const runRouterJson: TextGenerationOperations.Runner = Effect.fn(
      "SubjectAgentTextGeneration.run",
    )(function* (request) {
      const { operation, prompt } = request;
      const model = settings.auxiliaryModel || "auto/fast";

      const response = yield* router
        .chat(
          {
            model,
            system: "You are a precise assistant. Return only valid JSON matching the request.",
            messages: [{ role: "user", content: prompt }],
            temperature: 0.2,
            responseFormat: { type: "json_object" },
          },
          { taskKind: "text_generation" },
        )
        .pipe(
          Effect.mapError((cause) =>
            isTextGenerationError(cause)
              ? cause
              : new TextGenerationError({
                  operation,
                  detail: cause.message,
                  cause,
                }),
          ),
        );

      const text = extractMessageText(response.message).trim();
      if (!text) {
        return yield* new TextGenerationError({
          operation,
          detail: "The Subject Agent returned empty text generation output.",
        });
      }
      return yield* TextGenerationOperations.decodeJsonReply(request, "The Subject Agent", text);
    });

    return TextGenerationOperations.fromRunner(
      "SubjectAgentTextGeneration",
      TextGenerationOperations.withoutInvestigation("The Subject Agent", runRouterJson),
    );
  },
);
