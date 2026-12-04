import { assert, it } from "@effect/vitest";

import { SUBJECT_BUILTIN_MODEL_ALIASES } from "./model.ts";

it("maps Subject built-in models to Magpie router targets", () => {
  assert.deepStrictEqual(SUBJECT_BUILTIN_MODEL_ALIASES, {
    "subject/coding": "group/never-stuck",
    "subject/fast": "auto/fast",
    "subject/reasoning": "auto/reasoning",
    "subject/local": "auto/local",
  });
});
