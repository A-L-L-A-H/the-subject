import type { CanonicalUsage } from "../types.ts";

export type ModelTier = "frontier" | "balanced" | "fast" | "local";

export interface ModelPricingEntry {
  readonly modelPattern: string;
  readonly provider?: string | undefined;
  readonly inputPer1MTokensUsd: number;
  readonly outputPer1MTokensUsd: number;
  readonly cachedInputPer1MTokensUsd?: number | undefined;
  readonly cacheWritePer1MTokensUsd?: number | undefined;
  readonly reasoningPer1MTokensUsd?: number | undefined;
  readonly contextWindow: number;
  readonly maxOutputTokens?: number | undefined;
  readonly tier?: ModelTier | undefined;
}

export interface CostBreakdown {
  readonly matchedPattern: string | null;
  readonly inputCostUsd: number;
  readonly cachedInputCostUsd: number;
  readonly cacheWriteCostUsd: number;
  readonly outputCostUsd: number;
  readonly reasoningCostUsd: number;
  readonly totalCostUsd: number;
}

export const BUNDLED_MODEL_PRICING: ReadonlyArray<ModelPricingEntry> = [
  {
    modelPattern: "claude-opus-4",
    provider: "anthropic",
    inputPer1MTokensUsd: 15,
    outputPer1MTokensUsd: 75,
    cachedInputPer1MTokensUsd: 1.5,
    cacheWritePer1MTokensUsd: 18.75,
    contextWindow: 200_000,
    maxOutputTokens: 32_000,
    tier: "frontier",
  },
  {
    modelPattern: "claude-sonnet-4",
    provider: "anthropic",
    inputPer1MTokensUsd: 3,
    outputPer1MTokensUsd: 15,
    cachedInputPer1MTokensUsd: 0.3,
    cacheWritePer1MTokensUsd: 3.75,
    contextWindow: 200_000,
    maxOutputTokens: 64_000,
    tier: "balanced",
  },
  {
    modelPattern: "claude-haiku-4",
    provider: "anthropic",
    inputPer1MTokensUsd: 0.8,
    outputPer1MTokensUsd: 4,
    cachedInputPer1MTokensUsd: 0.08,
    cacheWritePer1MTokensUsd: 1,
    contextWindow: 200_000,
    maxOutputTokens: 16_384,
    tier: "fast",
  },
  {
    modelPattern: "gpt-5",
    provider: "openai",
    inputPer1MTokensUsd: 1.25,
    outputPer1MTokensUsd: 10,
    cachedInputPer1MTokensUsd: 0.125,
    contextWindow: 400_000,
    maxOutputTokens: 128_000,
    tier: "frontier",
  },
  {
    modelPattern: "gpt-4.1-mini",
    provider: "openai",
    inputPer1MTokensUsd: 0.4,
    outputPer1MTokensUsd: 1.6,
    cachedInputPer1MTokensUsd: 0.1,
    contextWindow: 1_047_576,
    maxOutputTokens: 32_768,
    tier: "fast",
  },
  {
    modelPattern: "gpt-4.1",
    provider: "openai",
    inputPer1MTokensUsd: 2,
    outputPer1MTokensUsd: 8,
    cachedInputPer1MTokensUsd: 0.5,
    contextWindow: 1_047_576,
    maxOutputTokens: 32_768,
    tier: "balanced",
  },
  {
    modelPattern: "gpt-4o-mini",
    provider: "openai",
    inputPer1MTokensUsd: 0.15,
    outputPer1MTokensUsd: 0.6,
    cachedInputPer1MTokensUsd: 0.075,
    contextWindow: 128_000,
    maxOutputTokens: 16_384,
    tier: "fast",
  },
  {
    modelPattern: "gpt-4o",
    provider: "openai",
    inputPer1MTokensUsd: 2.5,
    outputPer1MTokensUsd: 10,
    cachedInputPer1MTokensUsd: 1.25,
    contextWindow: 128_000,
    maxOutputTokens: 16_384,
    tier: "balanced",
  },
  {
    modelPattern: "o3",
    provider: "openai",
    inputPer1MTokensUsd: 2,
    outputPer1MTokensUsd: 8,
    cachedInputPer1MTokensUsd: 0.5,
    contextWindow: 200_000,
    maxOutputTokens: 100_000,
    tier: "frontier",
  },
  {
    modelPattern: "o4-mini",
    provider: "openai",
    inputPer1MTokensUsd: 1.1,
    outputPer1MTokensUsd: 4.4,
    cachedInputPer1MTokensUsd: 0.275,
    contextWindow: 200_000,
    maxOutputTokens: 100_000,
    tier: "fast",
  },
  {
    modelPattern: "gemini-2.5-pro",
    provider: "gemini",
    inputPer1MTokensUsd: 1.25,
    outputPer1MTokensUsd: 10,
    cachedInputPer1MTokensUsd: 0.31,
    contextWindow: 1_048_576,
    maxOutputTokens: 65_536,
    tier: "frontier",
  },
  {
    modelPattern: "gemini-2.5-flash",
    provider: "gemini",
    inputPer1MTokensUsd: 0.15,
    outputPer1MTokensUsd: 0.6,
    cachedInputPer1MTokensUsd: 0.0375,
    contextWindow: 1_048_576,
    maxOutputTokens: 65_536,
    tier: "fast",
  },
  {
    modelPattern: "deepseek-r1",
    inputPer1MTokensUsd: 0.55,
    outputPer1MTokensUsd: 2.19,
    cachedInputPer1MTokensUsd: 0.14,
    contextWindow: 128_000,
    maxOutputTokens: 32_768,
    tier: "frontier",
  },
  {
    modelPattern: "deepseek-chat",
    inputPer1MTokensUsd: 0.27,
    outputPer1MTokensUsd: 1.1,
    cachedInputPer1MTokensUsd: 0.07,
    contextWindow: 128_000,
    maxOutputTokens: 8_192,
    tier: "balanced",
  },
  {
    modelPattern: "qwen",
    provider: "ollama",
    inputPer1MTokensUsd: 0,
    outputPer1MTokensUsd: 0,
    cachedInputPer1MTokensUsd: 0,
    contextWindow: 32_768,
    maxOutputTokens: 8_192,
    tier: "local",
  },
  {
    modelPattern: "llama",
    provider: "ollama",
    inputPer1MTokensUsd: 0,
    outputPer1MTokensUsd: 0,
    cachedInputPer1MTokensUsd: 0,
    contextWindow: 131_072,
    maxOutputTokens: 8_192,
    tier: "local",
  },
];

export interface PricingCatalog {
  readonly lookup: (modelId: string, provider?: string) => ModelPricingEntry | undefined;
  readonly upsert: (entry: ModelPricingEntry) => void;
  readonly list: () => ReadonlyArray<ModelPricingEntry>;
  readonly getContextWindow: (modelId: string, provider?: string) => number | undefined;
  readonly estimateCostUsd: (
    modelId: string,
    usage: CanonicalUsage,
    provider?: string,
  ) => CostBreakdown;
}

function entryKey(entry: ModelPricingEntry): string {
  return `${entry.provider ?? "*"}::${entry.modelPattern.toLowerCase()}`;
}

export function createPricingCatalog(overrides?: ReadonlyArray<ModelPricingEntry>): PricingCatalog {
  const entries = new Map<string, ModelPricingEntry>();
  for (const item of BUNDLED_MODEL_PRICING) {
    entries.set(entryKey(item), item);
  }
  if (overrides) {
    for (const item of overrides) {
      entries.set(entryKey(item), item);
    }
  }

  const lookup = (modelId: string, provider?: string): ModelPricingEntry | undefined => {
    const normalizedModel = modelId.trim().toLowerCase();
    const normalizedProvider = provider?.trim().toLowerCase();

    let best: ModelPricingEntry | undefined;
    let bestScore = -1;

    for (const entry of entries.values()) {
      const pattern = entry.modelPattern.toLowerCase();
      const entryProvider = entry.provider?.toLowerCase();
      if (
        entryProvider !== undefined &&
        normalizedProvider !== undefined &&
        entryProvider !== normalizedProvider
      ) {
        continue;
      }
      if (entryProvider !== undefined && normalizedProvider === undefined) {
        // Still allow provider-tagged bundled entries to match by model pattern if caller didn't pass provider.
      }
      const exactModel = normalizedModel === pattern;
      const prefixModel = normalizedModel.startsWith(pattern);
      if (!exactModel && !prefixModel) continue;

      let score = pattern.length * 10;
      if (exactModel) score += 1000;
      if (normalizedProvider !== undefined && entryProvider === normalizedProvider) {
        score += 500;
      }
      if (score > bestScore) {
        bestScore = score;
        best = entry;
      }
    }
    return best;
  };

  return {
    lookup,
    upsert(entry) {
      entries.set(entryKey(entry), entry);
    },
    list() {
      return [...entries.values()];
    },
    getContextWindow(modelId, provider) {
      return lookup(modelId, provider)?.contextWindow;
    },
    estimateCostUsd(modelId, usage, provider) {
      const entry = lookup(modelId, provider);
      if (!entry) {
        return {
          matchedPattern: null,
          inputCostUsd: 0,
          cachedInputCostUsd: 0,
          cacheWriteCostUsd: 0,
          outputCostUsd: 0,
          reasoningCostUsd: 0,
          totalCostUsd: 0,
        };
      }
      const cachedTokens = Math.max(0, usage.cachedInputTokens ?? 0);
      const cacheWriteTokens = Math.max(0, usage.cacheCreationTokens ?? 0);
      const nonCachedInputTokens = Math.max(0, usage.inputTokens - cachedTokens);
      const reasoningTokens = Math.max(0, usage.reasoningTokens ?? 0);
      const outputTokens = Math.max(0, usage.outputTokens);

      const cachedRate = entry.cachedInputPer1MTokensUsd ?? entry.inputPer1MTokensUsd;
      const cacheWriteRate = entry.cacheWritePer1MTokensUsd ?? entry.inputPer1MTokensUsd;
      const reasoningRate = entry.reasoningPer1MTokensUsd ?? entry.outputPer1MTokensUsd;

      const inputCostUsd = (nonCachedInputTokens * entry.inputPer1MTokensUsd) / 1_000_000;
      const cachedInputCostUsd = (cachedTokens * cachedRate) / 1_000_000;
      const cacheWriteCostUsd = (cacheWriteTokens * cacheWriteRate) / 1_000_000;
      const outputCostUsd = (outputTokens * entry.outputPer1MTokensUsd) / 1_000_000;
      const reasoningCostUsd = (reasoningTokens * reasoningRate) / 1_000_000;

      return {
        matchedPattern: entry.modelPattern,
        inputCostUsd,
        cachedInputCostUsd,
        cacheWriteCostUsd,
        outputCostUsd,
        reasoningCostUsd,
        totalCostUsd:
          inputCostUsd + cachedInputCostUsd + cacheWriteCostUsd + outputCostUsd + reasoningCostUsd,
      };
    },
  };
}
