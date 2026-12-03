/**
 * Apache-2.0 rocksoul-world-inspired pure TypeScript scoring helpers.
 * No Effect context and no `any` by design.
 */

export interface IntentCandidate {
  readonly id: string;
  readonly intent: string;
  readonly confidence: number;
  readonly signals?: ReadonlyArray<string>;
}

export interface ScoredIntent extends IntentCandidate {
  readonly score: number;
}

export interface WorldRoute {
  readonly world: string;
  readonly confidence: number;
  readonly rationale: string;
}

export interface CognitiveContext {
  readonly goal?: string;
  readonly tags?: ReadonlyArray<string>;
  readonly preferredWorlds?: ReadonlyArray<string>;
}

const normalize = (value: string): ReadonlyArray<string> =>
  value
    .toLowerCase()
    .split(/[^a-z0-9]+/)
    .filter((token) => token.length > 0);

const overlap = (left: ReadonlyArray<string>, right: ReadonlyArray<string>): number => {
  if (left.length === 0 || right.length === 0) return 0;
  const set = new Set(right);
  const shared = left.filter((token) => set.has(token)).length;
  return shared / Math.max(left.length, set.size);
};

const clamp = (value: number): number => Math.min(1, Math.max(0, value));

/** Scores intents against a context using lexical grounding and declared confidence. */
export const scoreIntent = (
  candidate: IntentCandidate,
  context: CognitiveContext,
): ScoredIntent => {
  const intentTokens = normalize(candidate.intent);
  const contextTokens = [
    ...normalize(context.goal ?? ""),
    ...(context.tags ?? []).flatMap(normalize),
  ];
  const signalTokens = (candidate.signals ?? []).flatMap(normalize);
  const grounding = overlap(intentTokens, contextTokens);
  const signalMatch = overlap(signalTokens, contextTokens);
  const score = clamp(
    (clamp(candidate.confidence) * 0.5 + grounding * 0.35 + signalMatch * 0.15) * 1.2,
  );
  return { ...candidate, score: Number(score.toFixed(6)) };
};

export const rankIntents = (
  candidates: ReadonlyArray<IntentCandidate>,
  context: CognitiveContext,
): ReadonlyArray<ScoredIntent> =>
  candidates
    .map((candidate) => scoreIntent(candidate, context))
    .toSorted((a, b) => b.score - a.score || a.id.localeCompare(b.id));

/** Chooses a world with bounded confidence; ties resolve deterministically. */
export const routeWorld = (
  scored: ReadonlyArray<ScoredIntent>,
  context: CognitiveContext,
): WorldRoute | null => {
  const ranked = [...scored].toSorted((a, b) => b.score - a.score || a.id.localeCompare(b.id));
  const best = ranked[0];
  if (!best || best.score <= 0) return null;
  const preferences = (context.preferredWorlds ?? []).flatMap((world) =>
    normalize(world).map((token) => ({ token, world })),
  );
  const intentTokens = normalize(best.intent);
  const world = preferences.find((candidate) => intentTokens.includes(candidate.token))?.world;
  const selected = world ?? "general";
  const confidence = Number(clamp(best.score * (world ? 1 : 0.9)).toFixed(6));
  return {
    world: selected,
    confidence,
    rationale: world
      ? `intent '${best.intent}' matched preferred world '${selected}'`
      : `intent '${best.intent}' routed to default world`,
  };
};
