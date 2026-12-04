import { useState } from "react";
import { T, Var, useGT, msg, useMessages } from "gt-react";
import { cn } from "~/lib/utils";
import { Tooltip, TooltipTrigger, TooltipPopup } from "../ui/tooltip";
import {
  WorldId,
  type CanonExplorerConfig,
  type WorldDefinition,
} from "@thesubject/contracts/worlds";

interface CanonSource {
  id: string;
  title: string;
  world: "crayon" | "sin-can" | "mythos";
  lens: "textual" | "historical" | "doctrinal" | "comparative";
  excerpt: string;
  metadata: Record<string, unknown>;
}

interface PinnedSource extends CanonSource {
  pinnedAt: string;
}

interface CanonExplorerEngineProps {
  config: CanonExplorerConfig;
  worldDefinitions: Map<WorldId, WorldDefinition>;
  onUniversalTaskRequest?: (plan: unknown) => void;
}

const CANON_SOURCES: CanonSource[] = [
  // Crayon sources
  {
    id: "crayon-genesis",
    title: msg("The Genesis Scroll"),
    world: "crayon",
    lens: "textual",
    excerpt:
      "In the beginning was the Word, and the Word was made pigment. The first stroke carved possibility from void.",
    metadata: { author: "First Scribe", era: "Dawn Age", form: "scroll" },
  },
  {
    id: "crayon-chromatica",
    title: msg("Codex Chromatica"),
    world: "crayon",
    lens: "historical",
    excerpt:
      "Seven pigments, seven ages. Each hue carries the memory of what it has colored. Red remembers blood and rose alike.",
    metadata: { author: "Prism Weaver", era: "Age of Splendor", form: "codex" },
  },
  {
    id: "crayon-narrative-law",
    title: msg("Laws of Narrative Gravity"),
    world: "crayon",
    lens: "doctrinal",
    excerpt:
      "Every story exerts pull. Characters orbit themes. Plot bends around meaning. The author is not the gravity. Truth is.",
    metadata: { author: "Arch-Narrator", era: "Silver Age", form: "treatise" },
  },
  {
    id: "crayon-comparative-myth",
    title: msg("Comparative Mythologies of Color"),
    world: "crayon",
    lens: "comparative",
    excerpt:
      "Crayon's Red aligns with Mythos' Blood-Red and Sin-Can's Vital Spark. Three worlds, one archetypal current.",
    metadata: { author: "Cross-World Scholar", era: "Modern", form: "analysis" },
  },

  // Sin-Can sources
  {
    id: "sin-can-canon-law",
    title: msg("The Canonical Codex"),
    world: "sin-can",
    lens: "textual",
    excerpt:
      "Canon is not constraint but compass. Each decree points toward the True North of doctrinal coherence.",
    metadata: { author: "High Canonist", era: "Conciliar Age", form: "codex" },
  },
  {
    id: "sin-can-historical-councils",
    title: msg("Acts of the Seven Councils"),
    world: "sin-can",
    lens: "historical",
    excerpt:
      "First Council defined the Canon. Second guarded its borders. Third opened the gates to interpretation. The rest refined.",
    metadata: { author: "Council Scribe", era: "Conciliar Age", form: "acts" },
  },
  {
    id: "sin-can-doctrinal-commentary",
    title: msg("Commentary on Article VII"),
    world: "sin-can",
    lens: "doctrinal",
    excerpt:
      "Article VII binds the faithful to discernment, not blind obedience. The canon lives in the wrestling, not the settling.",
    metadata: { author: "Doctor Subtilis", era: "Scholastic Age", form: "commentary" },
  },
  {
    id: "sin-can-comparative-canon",
    title: msg("Canon Across the Three Realms"),
    world: "sin-can",
    lens: "comparative",
    excerpt:
      "Sin-Can's canon is law. Crayon's canon is pattern. Mythos' canon is myth. All three bind their worlds against chaos.",
    metadata: { author: "Comparative Canonist", era: "Modern", form: "treatise" },
  },

  // Mythos sources
  {
    id: "mythos-ur-myth",
    title: msg("The Ur-Myth Fragment"),
    world: "mythos",
    lens: "textual",
    excerpt:
      "Before names, there was the Dreamer. The Dreamer dreamed the World, and the World dreamed back. Recursion is the first archetype.",
    metadata: { author: "Anonymous", era: "Time Before Time", form: "fragment" },
  },
  {
    id: "mythos-historical-cycles",
    title: msg("Cycles of the Eternal Return"),
    world: "mythos",
    lens: "historical",
    excerpt:
      "Every age believes itself final. Every hero believes himself unique. The pattern consumes all certainty. This is the mercy of Mythos.",
    metadata: { author: "Chronicler of Cycles", era: "Every Age", form: "chronicle" },
  },
  {
    id: "mythos-doctrinal-archetypes",
    title: msg("Doctrine of the Archetypal Fields"),
    world: "mythos",
    lens: "doctrinal",
    excerpt:
      "The Hero, the Shadow, the Anima, the Wise Old One, these are not symbols but attractors. Stories fall into them like planets into gravity.",
    metadata: { author: "Archetype Warden", era: "Age of Mapping", form: "doctrine" },
  },
  {
    id: "mythos-comparative-symbolism",
    title: msg("Symbolic Resonance Table"),
    world: "mythos",
    lens: "comparative",
    excerpt:
      "The Tree (Mythos) = The Codex (Sin-Can) = The Narrative Arc (Crayon). Three forms, one structural constant: branching order from seed.",
    metadata: { author: "Symbolist", era: "Modern", form: "table" },
  },
];

type WorldColorKey = "rose" | "orange" | "cyan";

const WORLD_IDENTITY: Record<
  "crayon" | "sin-can" | "mythos",
  {
    name: string;
    shortName: string;
    description: string;
    emblem: React.ReactNode;
    color: WorldColorKey;
    primaryLens: "textual" | "historical" | "doctrinal" | "comparative";
  }
> = {
  crayon: {
    name: msg("Crayon: Creative Canon"),
    shortName: "Crayon",
    description: msg(
      "Where narrative law governs the physics of story. Pigment, pattern, and the gravity of tale.",
    ),
    emblem: (
      <svg viewBox="0 0 32 32" fill="none" xmlns="http://www.w3.org/2000/svg" aria-hidden="true">
        <path
          d="M4 28 L8 10 L24 10 L28 28"
          stroke="currentColor"
          strokeWidth="2"
          fill="none"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
        <path
          d="M8 10 L12 6 L20 6 L24 10"
          stroke="currentColor"
          strokeWidth="1.5"
          fill="none"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
        <ellipse
          cx="16"
          cy="18"
          rx="7"
          ry="4"
          stroke="currentColor"
          strokeWidth="1.5"
          fill="none"
        />
        <path
          d="M12 18 L14 20 L20 14"
          stroke="currentColor"
          strokeWidth="2"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
      </svg>
    ),
    color: "rose",
    primaryLens: "textual",
  },
  "sin-can": {
    name: msg("Sin-Can: Doctrinal Canon"),
    shortName: "Sin-Can",
    description: msg(
      "Where canonical law structures the architecture of belief. Decree, discernment, and the boundaries of orthodoxy.",
    ),
    emblem: (
      <svg viewBox="0 0 32 32" fill="none" xmlns="http://www.w3.org/2000/svg" aria-hidden="true">
        <circle cx="16" cy="16" r="13" stroke="currentColor" strokeWidth="2" fill="none" />
        <path
          d="M8 16 L16 8 L24 16 L16 24 Z"
          stroke="currentColor"
          strokeWidth="2"
          fill="none"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
        <path d="M16 8 L16 24" stroke="currentColor" strokeWidth="1" strokeDasharray="2 2" />
        <path d="M8 16 L24 16" stroke="currentColor" strokeWidth="1" strokeDasharray="2 2" />
        <circle cx="16" cy="16" r="3" fill="currentColor" opacity="0.2" />
      </svg>
    ),
    color: "orange",
    primaryLens: "doctrinal",
  },
  mythos: {
    name: msg("Mythos: Archetypal Canon"),
    shortName: "Mythos",
    description: msg(
      "Where mythic pattern reveals the deep structures of meaning. Archetype, cycle, and the recursion of dream.",
    ),
    emblem: (
      <svg viewBox="0 0 32 32" fill="none" xmlns="http://www.w3.org/2000/svg" aria-hidden="true">
        <path
          d="M16 2 L28 11 L28 21 L16 25 L4 21 L4 11 Z"
          stroke="currentColor"
          strokeWidth="2"
          fill="none"
        />
        <path d="M16 2 L16 25" stroke="currentColor" strokeWidth="1" strokeDasharray="2 2" />
        <path d="M4 11 L28 11" stroke="currentColor" strokeWidth="1" strokeDasharray="2 2" />
        <path d="M4 21 L28 21" stroke="currentColor" strokeWidth="1" strokeDasharray="2 2" />
        <ellipse
          cx="16"
          cy="16"
          rx="7"
          ry="5"
          stroke="currentColor"
          strokeWidth="1.5"
          fill="none"
        />
      </svg>
    ),
    color: "cyan",
    primaryLens: "comparative",
  },
};

const WORLD_COLOR_CLASSES: Record<
  WorldColorKey,
  { selector: string; identity: string; selected: string; action: string }
> = {
  rose: {
    selector: "bg-primary",
    identity: "bg-primary/10 text-primary dark:text-primary",
    selected: "border-primary bg-primary/10",
    action: "bg-primary text-primary-foreground hover:bg-primary",
  },
  orange: {
    selector: "bg-primary",
    identity: "bg-primary/10 text-primary dark:text-primary",
    selected: "border-primary bg-primary/10",
    action: "bg-primary text-primary-foreground hover:bg-primary",
  },
  cyan: {
    selector: "bg-primary",
    identity: "bg-primary/10 text-primary dark:text-primary",
    selected: "border-primary bg-primary/10",
    action: "bg-primary text-primary-foreground hover:bg-primary",
  },
};

const LENS_DEFINITIONS: Record<
  "textual" | "historical" | "doctrinal" | "comparative",
  {
    label: string;
    description: string;
    icon: React.ReactNode;
  }
> = {
  textual: {
    label: msg("Textual"),
    description: msg("Close reading of primary sources"),
    icon: (
      <svg viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true">
        <path d="M4 4 L12 4 L12 12 L4 12 Z" strokeLinecap="round" strokeLinejoin="round" />
        <path d="M6 7 L10 7" strokeLinecap="round" />
        <path d="M6 10 L10 10" strokeLinecap="round" />
      </svg>
    ),
  },
  historical: {
    label: msg("Historical"),
    description: msg("Contextual evolution across ages"),
    icon: (
      <svg viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true">
        <circle cx="8" cy="8" r="6" />
        <path d="M8 4 L8 8 L11 10" strokeLinecap="round" strokeLinejoin="round" />
      </svg>
    ),
  },
  doctrinal: {
    label: msg("Doctrinal"),
    description: msg("Systematic theological structure"),
    icon: (
      <svg viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true">
        <path d="M8 2 L14 8 L8 14 L2 8 Z" strokeLinecap="round" strokeLinejoin="round" />
        <path d="M8 2 L8 14" strokeLinecap="round" />
        <path d="M2 8 L14 8" strokeLinecap="round" />
      </svg>
    ),
  },
  comparative: {
    label: msg("Comparative"),
    description: msg("Cross-world resonance mapping"),
    icon: (
      <svg viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true">
        <circle cx="5" cy="5" r="3" />
        <circle cx="11" cy="11" r="3" />
        <path d="M8 5 L8 11" strokeLinecap="round" />
        <path d="M5 8 L11 8" strokeLinecap="round" />
      </svg>
    ),
  },
};

export function CanonExplorerEngine({
  config,
  worldDefinitions: _worldDefinitions,
  onUniversalTaskRequest,
}: CanonExplorerEngineProps) {
  const m = useMessages();
  const gt = useGT();
  const [activeWorld, setActiveWorld] = useState<"crayon" | "sin-can" | "mythos">(
    config.defaultWorld,
  );
  const [activeLens, setActiveLens] = useState(config.defaultLens);
  const [pinnedSources, setPinnedSources] = useState<PinnedSource[]>([]);
  const [searchQuery, setSearchQuery] = useState("");
  const [showPinnedOnly, setShowPinnedOnly] = useState(false);
  const [selectedSource, setSelectedSource] = useState<CanonSource | null>(null);

  const worldIdentity = WORLD_IDENTITY[activeWorld];
  const availableWorlds = config.availableWorlds;

  let filteredSources = CANON_SOURCES.filter((s) => {
    if (!config.enableCrossWorldComparison && s.world !== activeWorld) return false;
    if (showPinnedOnly && !pinnedSources.some((p) => p.id === s.id)) return false;
    if (searchQuery) {
      const q = searchQuery.toLowerCase();
      return (
        s.title.toLowerCase().includes(q) ||
        s.excerpt.toLowerCase().includes(q) ||
        s.lens.toLowerCase().includes(q)
      );
    }
    return true;
  });
  if (activeLens !== "comparative") {
    filteredSources = filteredSources.filter((s) => s.lens === activeLens);
  }

  const isPinned = (sourceId: string) => pinnedSources.some((p) => p.id === sourceId);

  const togglePin = (source: CanonSource) => {
    setPinnedSources((prev) => {
      if (prev.some((p) => p.id === source.id)) {
        return prev.filter((p) => p.id !== source.id);
      }
      if (prev.length >= config.maxPinnedSources) {
        return [...prev.slice(1), { ...source, pinnedAt: new Date().toISOString() }];
      }
      return [...prev, { ...source, pinnedAt: new Date().toISOString() }];
    });
  };

  const handleUniversalTaskRequest = () => {
    if (onUniversalTaskRequest && selectedSource) {
      onUniversalTaskRequest({
        goal: `Explore ${m(selectedSource.title)} through ${activeLens} lens in ${worldIdentity.shortName}`,
        source: selectedSource,
        world: activeWorld,
        lens: activeLens,
      });
    }
  };

  return (
    <div className="flex h-full w-full flex-col bg-background bg-background">
      {/* World Selector Bar */}
      <div className="flex items-center gap-2 px-4 py-3 border-b border-border/50 dark:border-border/50">
        <span className="text-sm font-medium text-muted-foreground dark:text-muted-foreground">
          <T>Canon World:</T>
        </span>
        <div className="flex items-center gap-1 bg-secondary/50 dark:bg-muted/50 rounded-lg p-1">
          {availableWorlds.map((w) => {
            const identity = WORLD_IDENTITY[w];
            return (
              <button
                key={w}
                onClick={() => setActiveWorld(w)}
                className={cn(
                  "flex items-center gap-1.5 px-3 py-1.5 rounded-md text-sm font-medium transition-all",
                  activeWorld === w
                    ? WORLD_COLOR_CLASSES[identity.color].selector
                    : "text-muted-foreground dark:text-muted-foreground hover:text-foreground dark:hover:text-foreground",
                )}
                aria-pressed={activeWorld === w}
              >
                <span className="h-4 w-4" aria-hidden="true">
                  {identity.emblem}
                </span>
                <T>
                  <Var>{m(identity.shortName)}</Var>
                </T>
              </button>
            );
          })}
        </div>
      </div>

      {/* World Identity Header */}
      <div className="px-4 py-4 border-b border-border/50 dark:border-border/50 bg-gradient-to-r from-transparent via-current/5 to-transparent">
        <div className="flex items-start gap-4">
          <div
            className={cn(
              "flex-shrink-0 flex h-14 w-14 items-center justify-center rounded-xl",
              WORLD_COLOR_CLASSES[worldIdentity.color].identity,
              "border border-current/30",
            )}
            aria-hidden="true"
          >
            <span className="text-2xl">{worldIdentity.emblem}</span>
          </div>
          <div className="flex-1 min-w-0">
            <h2 className="text-lg font-semibold truncate">
              <T>
                <Var>{m(worldIdentity.name)}</Var>
              </T>
            </h2>
            <p className="mt-1 text-sm text-muted-foreground dark:text-muted-foreground">
              <T>
                <Var>{m(worldIdentity.description)}</Var>
              </T>
            </p>
          </div>
        </div>
      </div>

      {/* Lens Selector */}
      <div className="px-4 py-3 border-b border-border/50 dark:border-border/50">
        <div className="flex items-center gap-2 flex-wrap">
          <span className="text-sm font-medium text-muted-foreground dark:text-muted-foreground">
            <T>Lens:</T>
          </span>
          <div className="flex items-center gap-1 bg-secondary/50 dark:bg-muted/50 rounded-lg p-1">
            {(["textual", "historical", "doctrinal", "comparative"] as const).map((lens) => {
              const def = LENS_DEFINITIONS[lens];
              const isComparative = lens === "comparative";
              const disabled = !config.enableCrossWorldComparison && isComparative;
              return (
                <Tooltip key={lens}>
                  <TooltipTrigger
                    render={
                      <button
                        type="button"
                        onClick={() => !disabled && setActiveLens(lens)}
                        disabled={disabled}
                        className={cn(
                          "flex items-center gap-1.5 px-3 py-1.5 rounded-md text-sm font-medium transition-all",
                          activeLens === lens
                            ? WORLD_COLOR_CLASSES[worldIdentity.color].selector
                            : "text-muted-foreground dark:text-muted-foreground hover:text-foreground dark:hover:text-foreground",
                          disabled && "opacity-40 cursor-not-allowed",
                        )}
                        aria-pressed={activeLens === lens}
                      >
                        <span className="h-4 w-4" aria-hidden="true">
                          {def.icon}
                        </span>
                        <T>{m(def.label)}</T>
                      </button>
                    }
                  />
                  <TooltipPopup>{m(def.description)}</TooltipPopup>
                </Tooltip>
              );
            })}
          </div>
        </div>
      </div>

      {/* Search & Filters */}
      <div className="px-4 py-3 border-b border-border/50 dark:border-border/50">
        <div className="flex items-center gap-3">
          <div className="relative flex-1">
            <svg
              className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground"
              fill="none"
              stroke="currentColor"
              viewBox="0 0 24 24"
              aria-hidden="true"
            >
              <path
                strokeLinecap="round"
                strokeLinejoin="round"
                strokeWidth={2}
                d="M21 21l-6-6m2-5a7 7 0 11-14 0 7 7 0 0114 0z"
              />
            </svg>
            <input
              type="search"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder={gt("Search canon sources...")}
              className="w-full pl-10 pr-4 py-2 text-sm bg-secondary/50 dark:bg-muted/50 border border-border/50 dark:border-border/50 rounded-lg placeholder:text-muted-foreground focus:outline-none focus:ring-2 focus:ring-accent/50 focus:ring-inset focus:border-transparent"
              aria-label={gt("Search canon sources")}
            />
          </div>
          <label className="flex items-center gap-2 text-sm text-muted-foreground dark:text-muted-foreground cursor-pointer">
            <input
              type="checkbox"
              checked={showPinnedOnly}
              onChange={(e) => setShowPinnedOnly(e.target.checked)}
              className="h-4 w-4 rounded border-border text-current focus:ring-2 focus:ring-accent/50 focus:ring-inset"
            />
            <T>Pinned only</T>
          </label>
        </div>
      </div>

      {/* Source List */}
      <div className="flex-1 overflow-y-auto px-4 py-4">
        {filteredSources.length === 0 ? (
          <div className="flex h-full items-center justify-center text-muted-foreground dark:text-muted-foreground">
            <T>No sources match your criteria.</T>
          </div>
        ) : (
          <div className="space-y-3" role="list" aria-label={gt("Canon sources")}>
            {filteredSources.map((source) => {
              const pinned = isPinned(source.id);
              const isSelected = selectedSource?.id === source.id;
              const worldIdentitySource = WORLD_IDENTITY[source.world];

              return (
                <article
                  key={source.id}
                  onClick={() => setSelectedSource(source)}
                  className={cn(
                    "group relative p-4 rounded-xl border transition-all cursor-pointer",
                    "hover:shadow-md hover:border-current/20",
                    isSelected
                      ? `border-2 bg-${worldIdentity.color}-500/10 shadow-lg`
                      : "border-border/50 dark:border-border/50",
                    pinned && "ring-1 ring-accent/50",
                  )}
                  role="listitem"
                  aria-selected={isSelected}
                >
                  <div className="flex items-start gap-3">
                    <div
                      className={cn(
                        "flex-shrink-0 flex h-9 w-9 items-center justify-center rounded-lg",
                        `bg-${worldIdentitySource.color}-500/10 text-${worldIdentitySource.color}-600 dark:text-${worldIdentitySource.color}-400`,
                      )}
                      aria-hidden="true"
                    >
                      <span className="text-sm">{worldIdentitySource.emblem}</span>
                    </div>

                    <div className="flex-1 min-w-0">
                      <div className="flex items-start justify-between gap-2">
                        <h4 className="font-medium truncate">
                          <T>
                            <Var>{m(source.title)}</Var>
                          </T>
                        </h4>
                        <div className="flex items-center gap-1.5">
                          <button
                            onClick={(e) => {
                              e.stopPropagation();
                              togglePin(source);
                            }}
                            className={cn(
                              "p-1.5 rounded transition-colors",
                              pinned
                                ? "text-accent bg-accent/10"
                                : "text-muted-foreground hover:text-accent",
                            )}
                            aria-label={pinned ? gt("Unpin source") : gt("Pin source")}
                            aria-pressed={pinned}
                          >
                            <svg
                              className="h-4 w-4"
                              fill={pinned ? "currentColor" : "none"}
                              stroke="currentColor"
                              viewBox="0 0 24 24"
                              aria-hidden="true"
                            >
                              <path
                                strokeLinecap="round"
                                strokeLinejoin="round"
                                strokeWidth={2}
                                d="M5 5a2 2 0 012-2h10a2 2 0 012 2v16l-7-3.5L5 21V5z"
                              />
                            </svg>
                          </button>
                        </div>
                      </div>

                      <div className="mt-1 flex items-center gap-2 text-xs text-muted-foreground dark:text-muted-foreground">
                        <span className="px-2 py-0.5 rounded bg-secondary/50 dark:bg-muted/50">
                          <T>
                            <Var>{source.world}</Var>
                          </T>
                        </span>
                        <span className="px-2 py-0.5 rounded bg-secondary/50 dark:bg-muted/50">
                          <T>
                            <Var>{source.lens}</Var>
                          </T>
                        </span>
                      </div>

                      <p className="mt-2 text-sm text-muted-foreground dark:text-muted-foreground line-clamp-3">
                        <T>
                          <Var>{source.excerpt}</Var>
                        </T>
                      </p>
                    </div>
                  </div>

                  {isSelected && (
                    <div className="mt-3 pt-3 border-t border-current/20 flex items-center justify-end gap-2">
                      <button
                        onClick={handleUniversalTaskRequest}
                        className={cn(
                          "px-3 py-1.5 text-sm font-medium rounded-lg transition-colors",
                          WORLD_COLOR_CLASSES[worldIdentity.color].action,
                        )}
                      >
                        <T>Request Universal Task</T>
                      </button>
                    </div>
                  )}
                </article>
              );
            })}
          </div>
        )}
      </div>

      {/* Pinned Sources Sidebar */}
      {pinnedSources.length > 0 && (
        <div className="border-t border-border/50 dark:border-border/50 bg-zinc-25/50 dark:bg-background">
          <div className="px-4 py-3 border-b border-border/50 dark:border-border/50 flex items-center justify-between">
            <h3 className="text-sm font-semibold">
              <T>
                Pinned Sources (<Var>{pinnedSources.length}</Var>/
                <Var>{config.maxPinnedSources}</Var>)
              </T>
            </h3>
          </div>
          <div className="px-4 py-3 max-h-48 overflow-y-auto">
            <div className="space-y-2">
              {pinnedSources.map((source) => (
                <div
                  key={source.id}
                  className="flex items-center gap-2 p-2 rounded-lg bg-background/50 dark:bg-muted/50 hover:bg-background/80 dark:hover:bg-accent/50 cursor-pointer"
                  onClick={() => setSelectedSource(source)}
                >
                  <span
                    className="h-6 w-6 flex-shrink-0 flex items-center justify-center rounded text-xs"
                    aria-hidden="true"
                  >
                    {WORLD_IDENTITY[source.world].emblem}
                  </span>
                  <span className="flex-1 truncate text-sm font-medium">{m(source.title)}</span>
                  <button
                    onClick={(e) => {
                      e.stopPropagation();
                      togglePin(source);
                    }}
                    className="text-accent hover:text-accent/80 p-1"
                    aria-label={gt("Unpin")}
                  >
                    <svg
                      className="h-4 w-4"
                      fill="currentColor"
                      viewBox="0 0 24 24"
                      aria-hidden="true"
                    >
                      <path d="M5 5a2 2 0 012-2h10a2 2 0 012 2v16l-7-3.5L5 21V5z" />
                    </svg>
                  </button>
                </div>
              ))}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
