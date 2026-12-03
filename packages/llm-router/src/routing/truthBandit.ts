// @effect-diagnostics globalDate:off globalRandom:off -- Pure bandit utilities default to wall-clock/PRNG only when callers omit deterministic time/random overrides.
export type TruthOutcomeSignal =
  | "compile_pass"
  | "test_pass"
  | "lint_pass"
  | "compile_fail"
  | "test_fail"
  | "retry"
  | "revert"
  | "user_accept"
  | "user_reject";

export interface TruthBanditKey {
  readonly repoKey: string;
  readonly language: string;
  readonly taskKind: string;
  readonly providerModelKey: string;
  readonly role?: string | undefined;
}

export interface TruthArmStats {
  readonly alpha: number;
  readonly beta: number;
  readonly ewmaScore: number;
  readonly observations: number;
  readonly passes: number;
  readonly failures: number;
  readonly reverts: number;
  readonly lastUpdatedAtMs: number;
}

export interface TruthArmEntry {
  readonly key: TruthBanditKey;
  readonly stats: TruthArmStats;
}

export interface TruthBanditOptions {
  readonly priorAlpha?: number | undefined;
  readonly priorBeta?: number | undefined;
  readonly ewmaAlpha?: number | undefined;
}

export interface TruthBandit {
  readonly recordOutcome: (
    key: TruthBanditKey,
    signal: TruthOutcomeSignal,
    options?: { readonly weight?: number | undefined; readonly nowMs?: number | undefined },
  ) => TruthArmStats;
  readonly getStats: (key: TruthBanditKey) => TruthArmStats;
  readonly listStats: (filter?: Partial<TruthBanditKey>) => ReadonlyArray<TruthArmEntry>;
  readonly sampleScore: (
    key: TruthBanditKey,
    options?: {
      readonly mode?: "thompson" | "mean" | "ucb" | undefined;
      readonly random?: (() => number) | undefined;
      readonly explorationC?: number | undefined;
    },
  ) => number;
  readonly exportState: () => ReadonlyArray<TruthArmEntry>;
  readonly importState: (entries: ReadonlyArray<TruthArmEntry>) => void;
  readonly reset: () => void;
}

const SIGNAL_REWARD: Record<
  TruthOutcomeSignal,
  { readonly reward: number; readonly defaultWeight: number }
> = {
  compile_pass: { reward: 1, defaultWeight: 1 },
  test_pass: { reward: 1, defaultWeight: 1.5 },
  lint_pass: { reward: 1, defaultWeight: 0.5 },
  user_accept: { reward: 1, defaultWeight: 1 },
  compile_fail: { reward: 0, defaultWeight: 1 },
  test_fail: { reward: 0, defaultWeight: 1.5 },
  retry: { reward: 0, defaultWeight: 0.75 },
  revert: { reward: 0, defaultWeight: 2 },
  user_reject: { reward: 0, defaultWeight: 1.25 },
};

function normalizeKey(key: TruthBanditKey): TruthBanditKey {
  const role = key.role?.trim();
  return role
    ? {
        repoKey: key.repoKey,
        language: key.language,
        taskKind: key.taskKind,
        providerModelKey: key.providerModelKey,
        role,
      }
    : {
        repoKey: key.repoKey,
        language: key.language,
        taskKind: key.taskKind,
        providerModelKey: key.providerModelKey,
      };
}

function serializeKey(key: TruthBanditKey): string {
  const normalized = normalizeKey(key);
  if (normalized.role !== undefined) {
    return JSON.stringify([
      normalized.repoKey,
      normalized.language,
      normalized.taskKind,
      normalized.providerModelKey,
      normalized.role,
    ]);
  }
  return JSON.stringify([
    normalized.repoKey,
    normalized.language,
    normalized.taskKind,
    normalized.providerModelKey,
  ]);
}

function sampleStandardNormal(random: () => number): number {
  const u1 = Math.max(1e-12, Math.min(1 - 1e-12, random()));
  const u2 = random();
  return Math.sqrt(-2 * Math.log(u1)) * Math.cos(2 * Math.PI * u2);
}

// Marsaglia-Tsang Gamma(shape, 1) sampler for Beta(alpha, beta).
function sampleGamma(shape: number, random: () => number): number {
  if (shape <= 0) return 0;
  if (shape < 1) {
    const u = Math.max(1e-12, random());
    return sampleGamma(shape + 1, random) * u ** (1 / shape);
  }
  const d = shape - 1 / 3;
  const c = 1 / Math.sqrt(9 * d);
  for (let i = 0; i < 1000; i += 1) {
    const x = sampleStandardNormal(random);
    const vBase = 1 + c * x;
    if (vBase <= 0) continue;
    const v = vBase * vBase * vBase;
    const u = Math.max(1e-12, random());
    if (u < 1 - 0.0331 * (x * x) * (x * x)) {
      return d * v;
    }
    if (Math.log(u) < 0.5 * x * x + d * (1 - v + Math.log(v))) {
      return d * v;
    }
  }
  return d;
}

export function sampleBeta(alpha: number, beta: number, random: () => number): number {
  const ga = sampleGamma(Math.max(1e-3, alpha), random);
  const gb = sampleGamma(Math.max(1e-3, beta), random);
  const total = ga + gb;
  return total > 0 ? ga / total : 0.5;
}

export function createTruthBandit(options?: TruthBanditOptions): TruthBandit {
  const priorAlpha = options?.priorAlpha ?? 2;
  const priorBeta = options?.priorBeta ?? 2;
  const ewmaAlpha = options?.ewmaAlpha ?? 0.25;
  const arms = new Map<string, { readonly key: TruthBanditKey; stats: TruthArmStats }>();

  const defaultStats = (): TruthArmStats => ({
    alpha: priorAlpha,
    beta: priorBeta,
    ewmaScore: priorAlpha / (priorAlpha + priorBeta),
    observations: 0,
    passes: 0,
    failures: 0,
    reverts: 0,
    lastUpdatedAtMs: 0,
  });

  const getStats = (key: TruthBanditKey): TruthArmStats => {
    return arms.get(serializeKey(key))?.stats ?? defaultStats();
  };

  return {
    recordOutcome(key, signal, opts) {
      const id = serializeKey(key);
      const existing = arms.get(id)?.stats ?? defaultStats();
      const spec = SIGNAL_REWARD[signal];
      const weight = Math.max(0.05, opts?.weight ?? spec.defaultWeight);
      const nowMs = opts?.nowMs ?? Date.now();
      const isPass = spec.reward >= 0.5;

      const next: TruthArmStats = {
        alpha: existing.alpha + spec.reward * weight,
        beta: existing.beta + (1 - spec.reward) * weight,
        ewmaScore: existing.ewmaScore * (1 - ewmaAlpha) + spec.reward * ewmaAlpha,
        observations: existing.observations + 1,
        passes: existing.passes + (isPass ? 1 : 0),
        failures: existing.failures + (isPass ? 0 : 1),
        reverts: existing.reverts + (signal === "revert" ? 1 : 0),
        lastUpdatedAtMs: nowMs,
      };
      const normalized = normalizeKey(key);
      arms.set(id, { key: normalized, stats: next });
      return next;
    },
    getStats,
    listStats(filter) {
      const normalizedFilterRole = filter?.role?.trim();
      const out: TruthArmEntry[] = [];
      for (const entry of arms.values()) {
        if (filter?.repoKey !== undefined && entry.key.repoKey !== filter.repoKey) continue;
        if (filter?.language !== undefined && entry.key.language !== filter.language) continue;
        if (filter?.taskKind !== undefined && entry.key.taskKind !== filter.taskKind) continue;
        if (
          filter?.providerModelKey !== undefined &&
          entry.key.providerModelKey !== filter.providerModelKey
        ) {
          continue;
        }
        if (filter?.role !== undefined && entry.key.role !== (normalizedFilterRole || undefined)) {
          continue;
        }
        out.push({ key: { ...entry.key }, stats: { ...entry.stats } });
      }
      return out;
    },
    sampleScore(key, opts) {
      const stats = getStats(key);
      const mode = opts?.mode ?? "thompson";
      const mean = stats.alpha / (stats.alpha + stats.beta);
      if (mode === "mean") {
        return 0.6 * mean + 0.4 * stats.ewmaScore;
      }
      if (mode === "ucb") {
        const c = opts?.explorationC ?? 0.5;
        let totalObs = 1;
        for (const entry of arms.values()) {
          totalObs += entry.stats.observations;
        }
        const bonus = c * Math.sqrt((2 * Math.log(totalObs)) / (stats.observations + 1));
        return Math.min(1.5, 0.6 * mean + 0.4 * stats.ewmaScore + bonus);
      }
      const rng = opts?.random ?? Math.random;
      const thompson = sampleBeta(stats.alpha, stats.beta, rng);
      return 0.65 * thompson + 0.35 * stats.ewmaScore;
    },
    exportState() {
      return [...arms.values()].map((entry) => ({
        key: { ...entry.key },
        stats: { ...entry.stats },
      }));
    },
    importState(entries) {
      arms.clear();
      for (const entry of entries) {
        const normalized = normalizeKey(entry.key);
        arms.set(serializeKey(normalized), {
          key: normalized,
          stats: { ...entry.stats },
        });
      }
    },
    reset() {
      arms.clear();
    },
  };
}
