import { scopeThreadRef } from "@thesubject/client-runtime/environment";
import { EnvironmentId, ThreadId, type ComposerContextId } from "@thesubject/contracts";
import { formatComposerContextReference } from "@thesubject/shared/composerContextReferences";
import { parseNewThreadLink } from "@thesubject/shared/promptLinks";
import { describe, expect, it } from "vite-plus/test";

import { useComposerDraftStore } from "~/stores/composerDraftStore";

import { composerPromptLink } from "./copyPromptLink";

describe("composerPromptLink", () => {
  it("shares a draft's context chips as their labels, as a sent message's link does", () => {
    const target = scopeThreadRef(EnvironmentId.make("env-1"), ThreadId.make("thread-1"));
    const image = formatComposerContextReference({
      kind: "image",
      contextId: "image_abc" as ComposerContextId,
      label: "screenshot.png",
    });
    useComposerDraftStore.getState().setPrompt(target, `Why does ${image} look wrong?`);

    const link = composerPromptLink({
      target,
      project: undefined,
      providers: [],
      threadModelSelection: null,
      threadStarted: false,
      withContext: false,
    });

    expect(link).not.toBeNull();
    const parsed = parseNewThreadLink(new URL(link!).search);
    expect(parsed).toMatchObject({
      ok: true,
      value: { prompt: { text: "Why does screenshot.png look wrong?" } },
    });
  });
});
