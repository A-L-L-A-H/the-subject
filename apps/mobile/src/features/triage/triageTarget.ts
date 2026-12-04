import { msg } from "gt-react-native";
import { m } from "../../i18n/messages";

/**
 * The machine triage runs on: the one on screen, else the first connected
 * machine whose server supports triage. The palette row names the pick.
 */
export function pickTriageEnvironment<Id extends string>(input: {
  readonly onScreen: Id | null;
  readonly connected: ReadonlyArray<Id>;
  readonly supportsTriage: (environmentId: Id) => boolean;
}): Id | null {
  return input.onScreen ?? input.connected.find(input.supportsTriage) ?? null;
}

/** Kind of triage the user can request. */
export type TriageKind = "review" | "bug" | "security";

/** Target returned by prepareTriage: a server-side prompt and optional metadata. */
export interface TriageTarget {
  readonly prompt: string;
  readonly title: string;
  readonly detail: string;
}

/** Extracts a TriageTarget from the server's prepareTriage result (which returns { prompt }). */
export function triageTarget(input: { readonly prompt: string }): TriageTarget | null {
  if (!input.prompt) return null;
  return {
    prompt: input.prompt,
    title: m(msg("Triage")),
    detail: m(msg("Prepared target for agent")),
  };
}
