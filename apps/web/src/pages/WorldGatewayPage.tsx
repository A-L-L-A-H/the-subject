import { useState, useMemo } from "react";
import { T, Var } from "gt-react";
import { cn } from "~/lib/utils";
import {
  WorldId,
  type WorldDefinition,
  type WorldGatewayState,
  type WorldGatewayAction,
} from "@thesubject/contracts/worlds";
import { WorldCard } from "../components/worlds/WorldCard";
import { Button } from "../components/ui/button";
import { Card, CardContent } from "../components/ui/card";
import { Input } from "../components/ui/input";
import { Textarea } from "../components/ui/textarea";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription, DialogFooter } from "../components/ui/dialog";
import { Badge } from "../components/ui/badge";
import { Separator } from "../components/ui/separator";
import { ScrollArea } from "../components/ui/scroll-area";

interface WorldGatewayPageProps {
  state: WorldGatewayState;
  worldDefinitions: Map<WorldId, WorldDefinition>;
  onAction: (action: WorldGatewayAction) => void;
}

const WORLD_CATEGORIES: Record<string, { label: string; worlds: WorldId[]; icon: React.ReactNode }> = {
  knowledge: {
    label: "Knowledge & Wisdom",
    worlds: ["moonwitness", "sidra"],
    icon: (
      <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true">
        <path d="M12 6.253v13m0-13C10.832 5.477 9.246 5 7.5 5S4.168 5.477 3 6.253v13C4.168 18.477 5.754 18 7.5 18s3.332.477 4.5 1.253m0-13C13.168 5.477 14.754 5 16.5 5c1.747 0 3.332.477 4.5 1.253v13C19.832 18.477 18.247 18 16.5 18c-1.746 0-3.332.477-4.5 1.253" />
      </svg>
    ),
  },
  technology: {
    label: "Technology & Architecture",
    worlds: ["arsy", "rocksoul-dx"],
    icon: (
      <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true">
        <rect x="2" y="3" width="20" height="14" rx="2" />
        <path d="M8 21h8" />
        <path d="M12 17v4" />
      </svg>
    ),
  },
  scripture: {
    label: "Scripture & Authoring",
    worlds: ["human-pen"],
    icon: (
      <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true">
        <path d="M12 3v18" />
        <path d="M3 9h18" />
        <path d="M3 15h18" />
        <path d="M3 21h18" />
      </svg>
    ),
  },
  creative: {
    label: "Creative & Narrative",
    worlds: ["crayon"],
    icon: (
      <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true">
        <path d="M12 19l7-7 3 3-7 7-3-3z" />
        <path d="M18 13l-1.5-7.5L2 2l3.5 14.5L13 18l5 5z" />
        <path d="M2 2l7.586 7.586" />
        <circle cx="11" cy="11" r="2" />
      </svg>
    ),
  },
  canon: {
    label: "Canon & Doctrine",
    worlds: ["sin-can", "mythos"],
    icon: (
      <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true">
        <path d="M4 19.5A2.5 2.5 0 0 1 6.5 17H20" />
        <path d="M6.5 2H20v20H6.5A2.5 2.5 0 0 1 4 19.5v-15A2.5 2.5 0 0 1 6.5 2z" />
      </svg>
    ),
  },
  society: {
    label: "Society & Justice",
    worlds: ["angel-with-shotgun"],
    icon: (
      <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true">
        <path d="M12 22c5.523 0 10-4.477 10-10S17.523 2 12 2 2 6.477 2 12s4.477 10 10 10z" />
        <path d="M12 6v10" />
        <path d="M8 12h8" />
      </svg>
    ),
  },
};

export function WorldGatewayPage({ state, worldDefinitions, onAction }: WorldGatewayPageProps) {
  const [selectedWorld, setSelectedWorld] = useState<WorldId | null>(null);
  const [showPromptDialog, setShowPromptDialog] = useState(false);
  const [userPrompt, setUserPrompt] = useState("");
  const [promptMode, setPromptMode] = useState<"universal" | "direct">("universal");

  const worldsArray = useMemo(() => Array.from(worldDefinitions.values()), [worldDefinitions]);
  const availableWorlds = useMemo(() => worldsArray.filter((w) => state.availableWorlds.includes(w.id)), [worldsArray, state.availableWorlds]);
  const recentWorlds = useMemo(() => worldsArray.filter((w) => state.recentWorlds.includes(w.id)), [worldsArray, state.recentWorlds]);

  const handleUniversalPrompt = () => {
    if (!userPrompt.trim()) return;
    onAction({ type: "SUBMIT_UNIVERSAL_PROMPT", prompt: userPrompt.trim() });
    setUserPrompt("");
    setShowPromptDialog(false);
  };

  const handleDirectEntry = (worldId: WorldId) => {
    onAction({ type: "ENTER_WORLD", worldId });
  };

  return (
    <div className="min-h-screen bg-gradient-to-br from-gray-50 via-white to-gray-50 dark:from-gray-950 dark:via-gray-900 dark:to-gray-950">
      {/* Background decorative elements */}
      <div className="fixed inset-0 overflow-hidden pointer-events-none" aria-hidden="true">
        <div className="absolute top-20 left-10 w-72 h-72 bg-indigo-500/10 rounded-full blur-3xl" />
        <div className="absolute bottom-20 right-10 w-96 h-96 bg-emerald-500/10 rounded-full blur-3xl" />
        <div className="absolute top-1/2 left-1/2 -translate-x-1/2 -translate-y-1/2 w-[600px] h-[600px] bg-rose-500/5 rounded-full blur-3xl" />
      </div>

      <main className="relative z-10 min-h-screen flex flex-col">
        {/* Hero Section */}
        <section className="relative flex-1 flex items-center justify-center px-4 py-16">
          <div className="mx-auto max-w-5xl w-full text-center">
            {/* Universal Prompt - The Core */}
            <div className="mb-12">
              <div className="inline-flex items-center gap-2 px-4 py-2 rounded-full bg-white/80 dark:bg-gray-900/80 backdrop-blur-sm border border-gray-200/50 dark:border-gray-700/50 shadow-lg mb-6">
                <span className="text-sm font-medium text-gray-600 dark:text-gray-400">
                  <T>Nine Worlds • One Gateway</T>
                </span>
              </div>

              <h1 className="text-5xl md:text-7xl font-bold tracking-tight text-gray-900 dark:text-white mb-6">
                <T>What would you like to accomplish?</T>
              </h1>

              <p className="text-xl text-gray-600 dark:text-gray-300 max-w-2xl mx-auto mb-10">
                <T>Describe your goal in your own words. The gateway will route you to the right world(s) — or orchestrate across all nine.</T>
              </p>

              {/* Universal Prompt Input */}
              <div className="max-w-3xl mx-auto">
                <div className="relative group">
                  <Textarea
                    value={userPrompt}
                    onChange={(e) => setUserPrompt(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === "Enter" && !e.shiftKey) {
                        e.preventDefault();
                        handleUniversalPrompt();
                      }
                    }}
                    placeholder='e.g., "Help me understand the doctrinal differences between Sin-Can and Mythos on the nature of authority"'
                    rows={3}
                    className={cn(
                      "w-full px-6 py-5 text-lg bg-white/90 dark:bg-gray-900/90 backdrop-blur-sm",
                      "border-2 rounded-2xl shadow-xl transition-all",
                      "placeholder:text-gray-400 dark:placeholder:text-gray-500",
                      "focus:outline-none focus:ring-4 focus:ring-indigo-500/20",
                      "group-hover:border-indigo-500/30 group-focus-within:border-indigo-500",
                      "border-gray-200/50 dark:border-gray-700/50"
                    )}
                    aria-label="Universal prompt - describe what you want to accomplish"
                  />
                  <div className="absolute bottom-3 right-3 flex items-center gap-2">
                    <Button
                      variant="outline"
                      size="sm"
                      onClick={() => setPromptMode("direct")}
                      className={cn(
                        "transition-colors",
                        promptMode === "direct"
                          ? "bg-indigo-500 text-white border-indigo-500"
                          : "text-gray-600 dark:text-gray-400 hover:text-gray-900 dark:hover:text-white"
                      )}
                    >
                      <T>Direct Entry</T>
                    </Button>
                    <Button
                      variant="outline"
                      size="sm"
                      onClick={() => setPromptMode("universal")}
                      className={cn(
                        "transition-colors",
                        promptMode === "universal"
                          ? "bg-indigo-500 text-white border-indigo-500"
                          : "text-gray-600 dark:text-gray-400 hover:text-gray-900 dark:hover:text-white"
                      )}
                    >
                      <T>Universal</T>
                    </Button>
                    <Button
                      size="lg"
                      onClick={handleUniversalPrompt}
                      disabled={!userPrompt.trim()}
                      className="bg-indigo-600 hover:bg-indigo-700 text-white px-6 py-3 rounded-xl shadow-lg hover:shadow-xl transition-all"
                    >
                      <T>Begin</T>
                    </Button>
                  </div>
                </div>

                <p className="mt-4 text-sm text-gray-500 dark:text-gray-400">
                  <T>Press Enter to submit • Shift+Enter for new line</T>
                </p>
              </div>
            </div>

            {/* Quick Actions */}
            <div className="flex items-center justify-center gap-4 flex-wrap mb-16">
              <Button
                variant="outline"
                size="sm"
                onClick={() => setShowPromptDialog(true)}
                className="gap-2"
              >
                <svg className="h-4 w-4" fill="none" stroke="currentColor" viewBox="0 0 24 24" aria-hidden="true">
                  <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M12 6v6m0 0v6m0-6h6m-6 0H6" />
                </svg>
                <T>Suggested Prompts</T>
              </Button>
              <Button
                variant="ghost"
                size="sm"
                onClick={() => handleDirectEntry("moonwitness")}
              >
                <T>Explore Moonwitness</T>
              </Button>
              <Button
                variant="ghost"
                size="sm"
                onClick={() => handleDirectEntry("crayon")}
              >
                <T>Enter Crayon</T>
              </Button>
              <Button
                variant="ghost"
                size="sm"
                onClick={() => handleDirectEntry("sin-can")}
              >
                <T>Browse Sin-Can</T>
              </Button>
            </div>
          </div>
        </section>

        {/* Worlds Grid */}
        <section className="px-4 py-12" aria-labelledby="worlds-heading">
          <div className="mx-auto max-w-7xl">
            <div className="mb-8 text-center">
              <h2 id="worlds-heading" className="text-3xl font-bold text-gray-900 dark:text-white mb-3">
                <T>Or Enter a World Directly</T>
              </h2>
              <p className="text-lg text-gray-600 dark:text-gray-400 max-w-2xl mx-auto">
                <T>Each world offers distinct capabilities, canon, and ways of working. Choose your entry point.</T>
              </p>
            </div>

            {/* Recent Worlds */}
            {recentWorlds.length > 0 && (
              <div className="mb-12">
                <div className="flex items-center justify-between mb-6">
                  <h3 className="text-lg font-semibold text-gray-900 dark:text-white flex items-center gap-2">
                    <svg className="h-5 w-5 text-gray-400" fill="none" stroke="currentColor" viewBox="0 0 24 24" aria-hidden="true">
                      <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M12 8v4l3 3m6-3a9 9 0 11-18 0 9 9 0 0118 0z" />
                    </svg>
                    <T>Recent Worlds</T>
                  </h3>
                </div>
                <div className="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-4 xl:grid-cols-5 gap-4">
                  {recentWorlds.map((world) => (
                    <WorldCard
                      key={world.id}
                      world={world}
                      onSelect={handleDirectEntry}
                      isActive={selectedWorld === world.id}
                    />
                  ))}
                </div>
              </div>
            )}

            {/* Categorized Worlds */}
            <div className="space-y-12">
              {Object.entries(WORLD_CATEGORIES).map(([categoryKey, category]) => {
                const categoryWorlds = availableWorlds.filter((w) => category.worlds.includes(w.id));
                if (categoryWorlds.length === 0) return null;

                return (
                  <div key={categoryKey}>
                    <div className="flex items-center gap-3 mb-6">
                      <div className="p-2 rounded-lg bg-gray-100 dark:bg-gray-800 text-gray-600 dark:text-gray-400" aria-hidden="true">
                        {category.icon}
                      </div>
                      <h3 className="text-xl font-semibold text-gray-900 dark:text-white">
                        <T><Var>{category.label}</Var></T>
                      </h3>
                    </div>
                    <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-4">
                      {categoryWorlds.map((world) => (
                        <WorldCard
                          key={world.id}
                          world={world}
                          onSelect={handleDirectEntry}
                          isActive={selectedWorld === world.id}
                        />
                      ))}
                    </div>
                  </div>
                );
              })}
            </div>

            {/* All Worlds Summary */}
            <div className="mt-16 pt-8 border-t border-gray-200/50 dark:border-gray-700/50">
              <h3 className="text-lg font-semibold text-gray-900 dark:text-white text-center mb-6">
                <T>All Nine Worlds at a Glance</T>
              </h3>
              <div className="overflow-x-auto">
                <table className="w-full min-w-[800px] text-sm">
                  <thead>
                    <tr className="border-b border-gray-200/50 dark:border-gray-700/50">
                      <th className="px-4 py-3 text-left font-medium text-gray-500 dark:text-gray-400"><T>World</T></th>
                      <th className="px-4 py-3 text-left font-medium text-gray-500 dark:text-gray-400"><T>Domain</T></th>
                      <th className="px-4 py-3 text-left font-medium text-gray-500 dark:text-gray-400"><T>Primary Activities</T></th>
                      <th className="px-4 py-3 text-left font-medium text-gray-500 dark:text-gray-400"><T>Canon Explorer</T></th>
                      <th className="px-4 py-3 text-left font-medium text-gray-500 dark:text-gray-400"><T>Status</T></th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-gray-200/50 dark:divide-gray-700/50">
                    {availableWorlds.map((world) => (
                      <tr key={world.id} className="hover:bg-gray-50/50 dark:hover:bg-gray-800/50 transition-colors cursor-pointer" onClick={() => handleDirectEntry(world.id)}>
                        <td className="px-4 py-4 font-medium text-gray-900 dark:text-white">
                          <T><Var>{world.name}</Var></T>
                        </td>
                        <td className="px-4 py-4 text-gray-600 dark:text-gray-400">
                          <Badge variant="outline" className="text-xs"><T><Var>{world.domain}</Var></T></Badge>
                        </td>
                        <td className="px-4 py-4 text-gray-600 dark:text-gray-400">
                          <div className="flex flex-wrap gap-1">
                            {world.primaryActivities.slice(0, 3).map((a, i) => (
                              <Badge key={i} variant="outline" className="text-xs"><T>{a}</T></Badge>
                            ))}
                            {world.primaryActivities.length > 3 && (
                              <Badge variant="outline" className="text-xs"><T>+<Var>{world.primaryActivities.length - 3}</Var> more</T></Badge>
                            )}
                          </div>
                        </td>
                        <td className="px-4 py-4">
                          {world.canonExplorer ? (
                            <Badge variant="secondary" className="text-xs"><T>Available</T></Badge>
                          ) : (
                            <Badge variant="outline" className="text-xs text-gray-400"><T>N/A</T></Badge>
                          )}
                        </td>
                        <td className="px-4 py-4">
                          {state.availableWorlds.includes(world.id) ? (
                            <Badge variant="outline" className="text-xs text-emerald-600 dark:text-emerald-400 border-emerald-200 dark:border-emerald-800"><T>Ready</T></Badge>
                          ) : (
                            <Badge variant="outline" className="text-xs text-gray-400"><T>Locked</T></Badge>
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          </div>
        </section>

        {/* Footer */}
        <footer className="px-4 py-8 border-t border-gray-200/50 dark:border-gray-700/50">
          <div className="mx-auto max-w-7xl text-center text-sm text-gray-500 dark:text-gray-400">
            <p>
              <T>Nine Worlds Gateway • Universal Human Prompt routing • Cross-world orchestration</T>
            </p>
          </div>
        </footer>
      </main>

      {/* Suggested Prompts Dialog */}
      <Dialog open={showPromptDialog} onOpenChange={setShowPromptDialog}>
        <DialogContent className="max-w-2xl">
          <DialogHeader>
            <DialogTitle>
              <T>Suggested Universal Prompts</T>
            </DialogTitle>
            <DialogDescription>
              <T>Click any prompt to use it, or customize before submitting.</T>
            </DialogDescription>
          </DialogHeader>
          <div className="py-4 space-y-3 max-h-96 overflow-y-auto">
            {SUGGESTED_PROMPTS.map((prompt, idx) => (
              <button
                key={idx}
                onClick={() => {
                  setUserPrompt(prompt);
                  setShowPromptDialog(false);
                }}
                className="w-full text-left p-4 rounded-lg border border-gray-200/50 dark:border-gray-700/50 hover:border-indigo-500/50 hover:bg-indigo-50/50 dark:hover:bg-indigo-900/20 transition-all text-sm"
              >
                <T>{prompt}</T>
              </button>
            ))}
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setShowPromptDialog(false)}>
              <T>Cancel</T>
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}

const SUGGESTED_PROMPTS: string[] = [
  "Compare how Crayon, Sin-Can, and Mythos each understand the concept of 'canon' and its authority",
  "Help me design a knowledge graph schema for tracking theological concepts across Sin-Can and Mythos",
  "I want to write a narrative that follows Crayon's narrative gravity laws but incorporates Mythos archetypes",
  "Analyze the doctrinal development of Article VII in Sin-Can and its historical councils",
  "Create a developer experience workflow that integrates Arsy's architecture patterns with Rocksoul DX tooling",
  "Explore how Moonwitness's knowledge synthesis could inform Angel with Shotgun's ethical deliberation framework",
  "Translate a passage from Human Pen's scriptorium tradition into Crayon's narrative framework",
  "Map the archetypal resonances between Mythos's Hero cycle and Sin-Can's canonical hero figures",
  "Design a cross-world Universal Task that requires Moonwitness research, Arsy implementation, and Angel with Shotgun review",
  "Help me understand the relationship between Sidra's contemplative wisdom and Crayon's creative process",
];