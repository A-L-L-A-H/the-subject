import { useState, Fragment } from "react";
import { T, Var, useGT, msg, useMessages } from "gt-react";
import { cn } from "~/lib/utils";
import {
  WorldId,
  type WorldDefinition,
  type WorldHomeModel,
  type WorldHomeSectionId,
  type UniversalTaskPlan,
  type UniversalTaskPlanStep,
  type UniversalApprovalAction,
} from "@thesubject/contracts/worlds";
import { CanonExplorerEngine } from "./CanonExplorerEngine";
import { Button } from "../ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "../ui/card";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "../ui/tabs";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
  DialogFooter,
} from "../ui/dialog";
import { Badge } from "../ui/badge";
import { Separator } from "../ui/separator";

interface WorldHomeViewProps {
  model: WorldHomeModel;
  allWorlds: Map<WorldId, WorldDefinition>;
  onWorldSelect: (worldId: WorldId) => void;
  onUniversalTaskApprove?: (plan: UniversalTaskPlan, stepId: string) => void;
  onUniversalTaskReject?: (plan: UniversalTaskPlan, stepId: string, reason: string) => void;
}

const SECTION_COMPONENTS: Record<
  WorldHomeSectionId,
  {
    label: string;
    description: string;
    icon: React.ReactNode;
    render: (
      world: WorldDefinition,
      worldDefinitions: Map<WorldId, WorldDefinition>,
    ) => React.ReactNode;
  }
> = {
  "knowledge-explorer": {
    label: msg("Knowledge Explorer"),
    description: msg("Browse, search, and synthesize across curated knowledge bases"),
    icon: (
      <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true">
        <path d="M21 21l-6-6m2-5a7 7 0 11-14 0 7 7 0 0114 0z" />
        <path d="M10 7v3m0 0l-2 2m2-2l2 2" />
      </svg>
    ),
    render: (world) => (
      <div className="space-y-4">
        <div className="text-center py-8">
          <T>
            Knowledge Explorer for <Var>{world.name}</Var>
          </T>
        </div>
        <p className="text-muted-foreground text-center">
          <T>Search and synthesize across {world.name}'s knowledge graph.</T>
        </p>
      </div>
    ),
  },
  "technology-center": {
    label: msg("Technology Center"),
    description: msg("Architecture patterns, code generation, and technical workflows"),
    icon: (
      <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true">
        <rect x="2" y="3" width="20" height="14" rx="2" />
        <path d="M8 21h8" />
        <path d="M12 17v4" />
      </svg>
    ),
    render: (world) => (
      <div className="space-y-4">
        <div className="text-center py-8">
          <T>
            Technology Center for <Var>{world.name}</Var>
          </T>
        </div>
        <p className="text-muted-foreground text-center">
          <T>Architecture patterns, code generation, and DevX workflows.</T>
        </p>
      </div>
    ),
  },
  scriptorium: {
    label: msg("Scriptorium"),
    description: msg("Authoring, translation, and scholarly commentary tools"),
    icon: (
      <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true">
        <path d="M12 3v18" />
        <path d="M3 9h18" />
        <path d="M3 15h18" />
        <path d="M3 21h18" />
      </svg>
    ),
    render: (world) => (
      <div className="space-y-4">
        <div className="text-center py-8">
          <T>
            Scriptorium for <Var>{world.name}</Var>
          </T>
        </div>
        <p className="text-muted-foreground text-center">
          <T>Author, translate, and commentate within {world.name}'s tradition.</T>
        </p>
      </div>
    ),
  },
  "knowledge-graph": {
    label: msg("Knowledge Graph"),
    description: msg("Visual exploration of entities, relationships, and concepts"),
    icon: (
      <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true">
        <circle cx="6" cy="6" r="3" />
        <circle cx="18" cy="18" r="3" />
        <circle cx="18" cy="6" r="3" />
        <circle cx="6" cy="18" r="3" />
        <path d="M9 6l9 9" />
        <path d="M9 18l9-9" />
      </svg>
    ),
    render: (world) => (
      <div className="space-y-4">
        <div className="text-center py-8">
          <T>
            Knowledge Graph for <Var>{world.name}</Var>
          </T>
        </div>
        <p className="text-muted-foreground text-center">
          <T>Visual exploration of entities and relationships in {world.name}.</T>
        </p>
      </div>
    ),
  },
  "creative-workbench": {
    label: msg("Creative Workbench"),
    description: msg("Worldbuilding, narrative design, and creative synthesis tools"),
    icon: (
      <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true">
        <path d="M12 19l7-7 3 3-7 7-3-3z" />
        <path d="M18 13l-1.5-7.5L2 2l3.5 14.5L13 18l5 5z" />
        <path d="M2 2l7.586 7.586" />
        <circle cx="11" cy="11" r="2" />
      </svg>
    ),
    render: (world) => (
      <div className="space-y-4">
        <div className="text-center py-8">
          <T>
            Creative Workbench for <Var>{world.name}</Var>
          </T>
        </div>
        <p className="text-muted-foreground text-center">
          <T>Worldbuilding, narrative design, and creative synthesis.</T>
        </p>
      </div>
    ),
  },
  "canon-explorer": {
    label: msg("Canon Explorer"),
    description: msg("Navigate canonical texts, doctrines, and cross-world resonances"),
    icon: (
      <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true">
        <path d="M4 19.5A2.5 2.5 0 0 1 6.5 17H20" />
        <path d="M6.5 2H20v20H6.5A2.5 2.5 0 0 1 4 19.5v-15A2.5 2.5 0 0 1 6.5 2z" />
      </svg>
    ),
    render: (world, worldDefinitions) => (
      <CanonExplorerEngine config={world.canonExplorer!} worldDefinitions={worldDefinitions} />
    ),
  },
  "society-and-justice": {
    label: msg("Society & Justice"),
    description: msg("Ethical deliberation, justice review, and community governance"),
    icon: (
      <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true">
        <path d="M12 22c5.523 0 10-4.477 10-10S17.523 2 12 2 2 6.477 2 12s4.477 10 10 10z" />
        <path d="M12 6v10" />
        <path d="M8 12h8" />
      </svg>
    ),
    render: (world) => (
      <div className="space-y-4">
        <div className="text-center py-8">
          <T>
            Society & Justice for <Var>{world.name}</Var>
          </T>
        </div>
        <p className="text-muted-foreground text-center">
          <T>Ethical deliberation, justice review, and governance tools.</T>
        </p>
      </div>
    ),
  },
};

const WORLD_HOME_DEFINITIONS: Record<
  WorldId,
  {
    name: string;
    tagline: string;
    description: string;
    emblem: React.ReactNode;
    color: string;
    gradient: string;
  }
> = {
  moonwitness: {
    name: msg("Moonwitness"),
    tagline: msg("Knowledge Graph & Synthesis"),
    description: msg(
      "Where research converges into living knowledge. Trace connections, synthesize insights, and witness understanding emerge.",
    ),
    emblem: (
      <svg viewBox="0 0 48 48" fill="none" xmlns="http://www.w3.org/2000/svg" aria-hidden="true">
        <circle cx="24" cy="24" r="22" stroke="currentColor" strokeWidth="2" opacity="0.3" />
        <path
          d="M24 8 C35 8 42 15 42 24 C42 33 35 40 24 40 C13 40 6 33 6 24 C6 15 13 8 24 8"
          stroke="currentColor"
          strokeWidth="3"
          fill="none"
        />
        <circle cx="24" cy="24" r="7" fill="currentColor" opacity="0.9" />
        <ellipse
          cx="24"
          cy="24"
          rx="13"
          ry="5"
          stroke="currentColor"
          strokeWidth="2"
          fill="none"
          transform="rotate(-20 24 24)"
        />
        <ellipse
          cx="24"
          cy="24"
          rx="11"
          ry="4"
          stroke="currentColor"
          strokeWidth="1.5"
          fill="none"
          transform="rotate(20 24 24)"
        />
      </svg>
    ),
    color: "indigo",
    gradient: "from-indigo-500/20 via-transparent to-violet-500/20",
  },
  arsy: {
    name: msg("Arsy"),
    tagline: msg("Technology Center & Architecture"),
    description: msg(
      "Where patterns become architectures. Design systems, generate code, and engineer resilient technical foundations.",
    ),
    emblem: (
      <svg viewBox="0 0 48 48" fill="none" xmlns="http://www.w3.org/2000/svg" aria-hidden="true">
        <rect
          x="6"
          y="6"
          width="36"
          height="36"
          rx="5"
          stroke="currentColor"
          strokeWidth="2"
          fill="none"
        />
        <path
          d="M12 18 L24 10 L36 18"
          stroke="currentColor"
          strokeWidth="3"
          fill="none"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
        <path
          d="M12 24 L24 32 L36 24"
          stroke="currentColor"
          strokeWidth="3"
          fill="none"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
        <circle cx="24" cy="24" r="5" fill="currentColor" opacity="0.2" />
        <path
          d="M18 24 L22 28 L30 20"
          stroke="currentColor"
          strokeWidth="2.5"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
      </svg>
    ),
    color: "emerald",
    gradient: "from-emerald-500/20 via-transparent to-teal-500/20",
  },
  "human-pen": {
    name: msg("Human Pen"),
    tagline: msg("Scriptorium & Authoring"),
    description: msg(
      "Where words become witness. Author, translate, commentate, every stroke carries the weight of tradition and the light of insight.",
    ),
    emblem: (
      <svg viewBox="0 0 48 48" fill="none" xmlns="http://www.w3.org/2000/svg" aria-hidden="true">
        <path
          d="M8 40 L24 8 L40 40"
          stroke="currentColor"
          strokeWidth="2.5"
          fill="none"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
        <path d="M14 34 L34 34" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" />
        <path d="M24 8 L24 34" stroke="currentColor" strokeWidth="2" strokeDasharray="5 5" />
        <ellipse cx="24" cy="5" rx="5" ry="3" fill="currentColor" opacity="0.15" />
        <path d="M20 3 L28 3" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" />
        <path d="M24 1 L24 7" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" />
      </svg>
    ),
    color: "amber",
    gradient: "from-warning/20 via-transparent to-primary/20",
  },
  sidra: {
    name: msg("Sidra"),
    tagline: msg("Wisdom & Contemplation"),
    description: msg(
      "Where questions become counsel. Contemplate, integrate, and receive guidance rooted in perennial wisdom traditions.",
    ),
    emblem: (
      <svg viewBox="0 0 48 48" fill="none" xmlns="http://www.w3.org/2000/svg" aria-hidden="true">
        <path
          d="M24 4 C35 4 42 11 42 20 C42 29 35 36 24 36 C13 36 6 29 6 20 C6 11 13 4 24 4"
          stroke="currentColor"
          strokeWidth="2.5"
          fill="none"
        />
        <path d="M24 4 L24 36" stroke="currentColor" strokeWidth="2" strokeDasharray="4 4" />
        <circle cx="24" cy="20" r="8" fill="currentColor" opacity="0.1" />
        <path
          d="M16 20 L22 26 L32 14"
          stroke="currentColor"
          strokeWidth="3"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
        <ellipse
          cx="24"
          cy="20"
          rx="11"
          ry="3.5"
          stroke="currentColor"
          strokeWidth="1.5"
          fill="none"
        />
      </svg>
    ),
    color: "violet",
    gradient: "from-violet-500/20 via-transparent to-purple-500/20",
  },
  "rocksoul-dx": {
    name: msg("Rocksoul DX"),
    tagline: msg("Developer Experience & Tooling"),
    description: msg(
      "Where friction becomes flow. Craft tools, design workflows, and elevate the developer experience to an art form.",
    ),
    emblem: (
      <svg viewBox="0 0 48 48" fill="none" xmlns="http://www.w3.org/2000/svg" aria-hidden="true">
        <polygon
          points="24,3 44,12 44,36 24,45 4,36 4,12"
          stroke="currentColor"
          strokeWidth="2.5"
          fill="none"
        />
        <polygon
          points="24,10 38,18 38,34 24,42 10,34 10,18"
          stroke="currentColor"
          strokeWidth="2"
          fill="none"
          opacity="0.5"
        />
        <path d="M24 10 L24 42" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" />
        <path d="M10 18 L38 34" stroke="currentColor" strokeWidth="2" strokeDasharray="5 5" />
        <path d="M38 18 L10 34" stroke="currentColor" strokeWidth="2" strokeDasharray="5 5" />
        <circle cx="24" cy="26" r="3.5" fill="currentColor" opacity="0.9" />
      </svg>
    ),
    color: "slate",
    gradient: "from-muted/20 via-transparent to-muted/20",
  },
  crayon: {
    name: msg("Crayon"),
    tagline: msg("Creative Workbench & Narrative Law"),
    description: msg(
      "Where narrative gravity shapes reality. Write worlds, design stories, and discover the laws that govern every tale.",
    ),
    emblem: (
      <svg viewBox="0 0 48 48" fill="none" xmlns="http://www.w3.org/2000/svg" aria-hidden="true">
        <path
          d="M6 42 L12 10 L36 10 L42 42"
          stroke="currentColor"
          strokeWidth="2.5"
          fill="none"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
        <path
          d="M12 10 L18 4 L30 4 L36 10"
          stroke="currentColor"
          strokeWidth="2"
          fill="none"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
        <ellipse cx="24" cy="26" rx="10" ry="6" stroke="currentColor" strokeWidth="2" fill="none" />
        <path
          d="M18 26 L22 30 L30 22"
          stroke="currentColor"
          strokeWidth="2.5"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
        <circle cx="14" cy="22" r="2.5" fill="currentColor" opacity="0.6" />
        <circle cx="34" cy="32" r="1.5" fill="currentColor" opacity="0.4" />
      </svg>
    ),
    color: "rose",
    gradient: "from-primary/20 via-transparent to-accent/20",
  },
  "sin-can": {
    name: msg("Sin-Can"),
    tagline: msg("Canon Explorer & Doctrinal Analysis"),
    description: msg(
      "Where canon becomes compass. Navigate decrees, discern doctrine, and trace the boundaries that preserve coherence.",
    ),
    emblem: (
      <svg viewBox="0 0 48 48" fill="none" xmlns="http://www.w3.org/2000/svg" aria-hidden="true">
        <circle cx="24" cy="24" r="20" stroke="currentColor" strokeWidth="2.5" fill="none" />
        <path
          d="M12 24 L24 12 L36 24 L24 36 Z"
          stroke="currentColor"
          strokeWidth="3"
          fill="none"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
        <path d="M24 12 L24 36" stroke="currentColor" strokeWidth="2" strokeDasharray="5 5" />
        <path d="M12 24 L36 24" stroke="currentColor" strokeWidth="2" strokeDasharray="5 5" />
        <circle cx="24" cy="24" r="5" fill="currentColor" opacity="0.15" />
        <path
          d="M19 19 L22 22 L28 16"
          stroke="currentColor"
          strokeWidth="2.5"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
      </svg>
    ),
    color: "orange",
    gradient: "from-primary/20 via-transparent to-warning/20",
  },
  mythos: {
    name: msg("Mythos"),
    tagline: msg("Archetypal Mapping & Symbolic Interpretation"),
    description: msg(
      "Where myth reveals structure. Map archetypes, trace cycles, and interpret the symbolic resonance that binds all stories.",
    ),
    emblem: (
      <svg viewBox="0 0 48 48" fill="none" xmlns="http://www.w3.org/2000/svg" aria-hidden="true">
        <path
          d="M24 4 L42 18 L42 34 L24 40 L6 34 L6 18 Z"
          stroke="currentColor"
          strokeWidth="2.5"
          fill="none"
        />
        <path d="M24 4 L24 40" stroke="currentColor" strokeWidth="2" strokeDasharray="4 4" />
        <path d="M6 18 L42 18" stroke="currentColor" strokeWidth="2" strokeDasharray="4 4" />
        <path d="M6 34 L42 34" stroke="currentColor" strokeWidth="2" strokeDasharray="4 4" />
        <ellipse
          cx="24"
          cy="24"
          rx="10"
          ry="7.5"
          stroke="currentColor"
          strokeWidth="2"
          fill="none"
        />
        <path
          d="M18 24 L22 28 L28 20"
          stroke="currentColor"
          strokeWidth="3"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
        <circle cx="24" cy="24" r="2.5" fill="currentColor" opacity="0.9" />
      </svg>
    ),
    color: "cyan",
    gradient: "from-primary/20 via-transparent to-info/20",
  },
  "angel-with-shotgun": {
    name: msg("Angel with Shotgun"),
    tagline: msg("Justice Review & Ethical Governance"),
    description: msg(
      "Where mercy meets mandate. Deliberate ethics, review justice, and govern communities with courage and compassion.",
    ),
    emblem: (
      <svg viewBox="0 0 48 48" fill="none" xmlns="http://www.w3.org/2000/svg" aria-hidden="true">
        <path
          d="M24 4 L36 16 L32 44 L16 44 L12 16 Z"
          stroke="currentColor"
          strokeWidth="2.5"
          fill="none"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
        <path d="M24 4 L24 44" stroke="currentColor" strokeWidth="2" strokeDasharray="5 5" />
        <path d="M16 22 L32 22" stroke="currentColor" strokeWidth="2" strokeDasharray="5 5" />
        <ellipse cx="24" cy="13" rx="8" ry="5" stroke="currentColor" strokeWidth="2" fill="none" />
        <path
          d="M20 11 L24 15 L28 11"
          stroke="currentColor"
          strokeWidth="2.5"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
        <path d="M24 15 L24 25" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" />
        <path d="M16 28 L10 38" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" />
        <path d="M32 28 L38 38" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" />
      </svg>
    ),
    color: "red",
    gradient: "from-destructive/20 via-transparent to-rose-500/20",
  },
};

export function WorldHomeView({
  model,
  allWorlds,
  onWorldSelect,
  onUniversalTaskApprove,
  onUniversalTaskReject,
}: WorldHomeViewProps) {
  const gt = useGT();
  const m = useMessages();
  const [activeSection, setActiveSection] = useState<WorldHomeSectionId>(
    model.sections[0]?.id ?? "knowledge-explorer",
  );
  const [showApprovalDialog, setShowApprovalDialog] = useState<{
    plan: UniversalTaskPlan;
    step: UniversalTaskPlanStep;
  } | null>(null);
  const [rejectionReason, setRejectionReason] = useState("");
  const worldDef = allWorlds.get(model.world);
  const homeDef = WORLD_HOME_DEFINITIONS[model.world];

  if (!worldDef || !homeDef) {
    return (
      <div className="flex h-full items-center justify-center">
        <T>
          World not found: <Var>{model.world}</Var>
        </T>
      </div>
    );
  }

  const handleApprovalAction = (action: "approve" | "reject") => {
    if (!showApprovalDialog) return;
    const { plan, step } = showApprovalDialog;
    if (action === "approve") {
      onUniversalTaskApprove?.(plan, step.id);
    } else {
      onUniversalTaskReject?.(plan, step.id, rejectionReason);
      setRejectionReason("");
    }
    setShowApprovalDialog(null);
  };

  return (
    <div
      className={cn(
        "flex h-full w-full flex-col",
        `bg-gradient-to-br ${homeDef.gradient} from-background via-background to-background`,
      )}
    >
      {/* World Header */}
      <header className="relative px-6 py-5 border-b border-border/10 dark:border-border/50">
        <div className="mx-auto max-w-7xl">
          <div className="flex items-start justify-between gap-6">
            <div className="flex items-center gap-5">
              <div
                className={cn(
                  "flex-shrink-0 flex h-18 w-18 items-center justify-center rounded-2xl",
                  `bg-primary/20 text-primary dark:text-primary border border-primary/30`,
                )}
                aria-hidden="true"
              >
                <span className="text-3xl">{homeDef.emblem}</span>
              </div>
              <div>
                <div className="flex items-center gap-3">
                  <h1 className="text-3xl font-bold tracking-tight">
                    <T>
                      <Var>{homeDef.name}</Var>
                    </T>
                  </h1>
                  <span
                    className={cn(
                      "px-3 py-1 text-sm font-medium rounded-full",
                      `bg-primary/20 text-primary dark:text-primary border border-primary/30`,
                    )}
                  >
                    <T>
                      <Var>{homeDef.tagline}</Var>
                    </T>
                  </span>
                </div>
                <p className="mt-2 text-lg text-muted-foreground max-w-2xl">
                  <T>
                    <Var>{homeDef.description}</Var>
                  </T>
                </p>
              </div>
            </div>

            <div className="flex-shrink-0 flex items-center gap-3">
              <Button
                variant="outline"
                size="sm"
                onClick={() => onWorldSelect("moonwitness")}
                className="hidden sm:flex"
              >
                <T>All Worlds</T>
              </Button>
              <Button variant="default" size="sm" onClick={() => onWorldSelect(model.world)}>
                <T>
                  Enter <Var>{homeDef.name}</Var>
                </T>
              </Button>
            </div>
          </div>
        </div>
      </header>

      {/* Section Navigation */}
      <nav className="px-6 pb-4" aria-label={gt("World sections")}>
        <div className="mx-auto max-w-7xl overflow-x-auto">
          <Tabs value={activeSection} onValueChange={setActiveSection} className="w-full">
            <TabsList variant="inline" className="grid w-full" role="tablist">
              {model.sections.map((section) => {
                const sectionDef = SECTION_COMPONENTS[section.id];
                return (
                  <TabsTrigger key={section.id} value={section.id} variant="section" role="tab">
                    <span className="h-5 w-5" aria-hidden="true">
                      {sectionDef.icon}
                    </span>
                    <T>
                      <Var>{m(sectionDef.label)}</Var>
                    </T>
                    {section.capabilities.length > 0 && (
                      <Badge variant="outline" size="sm">
                        {section.capabilities.length}
                      </Badge>
                    )}
                  </TabsTrigger>
                );
              })}
            </TabsList>
          </Tabs>
        </div>
      </nav>

      {/* Section Content */}
      <main className="flex-1 overflow-y-auto px-6 pb-6 scrollbar-gutter-both">
        <div className="mx-auto max-w-7xl">
          <TabsContent value={activeSection} variant="animated">
            {SECTION_COMPONENTS[activeSection]?.render(worldDef, allWorlds) ?? (
              <div className="py-12 text-center text-muted-foreground">
                <T>
                  Section <Var>{activeSection}</Var> not implemented
                </T>
              </div>
            )}
          </TabsContent>
        </div>
      </main>

      {/* Cross-World Universal Task Approval Dialog */}
      <Dialog
        open={!!showApprovalDialog}
        onOpenChange={(open) => !open && setShowApprovalDialog(null)}
      >
        <DialogContent className="max-w-2xl">
          {showApprovalDialog && (
            <Fragment>
              <DialogHeader>
                <DialogTitle>
                  <T>Universal Task Approval Required</T>
                </DialogTitle>
                <DialogDescription>
                  <T>
                    Step <Var>{showApprovalDialog.step.title}</Var> in plan{" "}
                    <Var>{showApprovalDialog.plan.goal}</Var>
                    requires your approval before proceeding across{" "}
                    <Var>{showApprovalDialog.plan.involvedWorlds.length}</Var> world(s).
                  </T>
                </DialogDescription>
              </DialogHeader>

              <div className="space-y-4 py-4">
                <Card>
                  <CardHeader variant="compact">
                    <CardTitle size="lg">
                      <T>
                        <Var>{showApprovalDialog.step.title}</Var>
                      </T>
                    </CardTitle>
                  </CardHeader>
                  <CardContent variant="tight">
                    <p className="text-muted-foreground mb-4">
                      <T>
                        <Var>{showApprovalDialog.step.description}</Var>
                      </T>
                    </p>

                    <div className="space-y-2 text-sm">
                      <div className="flex items-center justify-between">
                        <span className="text-muted-foreground">
                          <T>Kind:</T>
                        </span>
                        <Badge variant="outline">
                          <T>
                            <Var>{showApprovalDialog.step.kind}</Var>
                          </T>
                        </Badge>
                      </div>
                      <div className="flex items-center justify-between">
                        <span className="text-muted-foreground">
                          <T>Primary World:</T>
                        </span>
                        <Badge variant="secondary">
                          <T>
                            <Var>{showApprovalDialog.step.world}</Var>
                          </T>
                        </Badge>
                      </div>
                      <div className="flex items-center justify-between">
                        <span className="text-muted-foreground">
                          <T>Involved Worlds:</T>
                        </span>
                        <div className="flex flex-wrap gap-1">
                          {showApprovalDialog.step.involvedWorlds.map((w) => (
                            <Badge key={w} variant="outline">
                              <T>
                                <Var>{w}</Var>
                              </T>
                            </Badge>
                          ))}
                        </div>
                      </div>
                      <div className="flex items-center justify-between">
                        <span className="text-muted-foreground">
                          <T>Requires Approval:</T>
                        </span>
                        <Badge
                          variant={showApprovalDialog.step.requiresApproval ? "default" : "outline"}
                        >
                          <T>{showApprovalDialog.step.requiresApproval ? "Yes" : "No"}</T>
                        </Badge>
                      </div>
                      {showApprovalDialog.step.dependsOn.length > 0 && (
                        <div className="flex items-start justify-between">
                          <span className="text-muted-foreground">
                            <T>Depends On:</T>
                          </span>
                          <div className="flex flex-wrap gap-1">
                            {showApprovalDialog.step.dependsOn.map((dep) => (
                              <Badge key={dep} variant="outline">
                                <T>
                                  <Var>{dep}</Var>
                                </T>
                              </Badge>
                            ))}
                          </div>
                        </div>
                      )}
                    </div>
                  </CardContent>
                </Card>

                {showApprovalDialog.step.approvalAction && (
                  <div className="p-4 bg-warning-surface border border-warning/50 rounded-lg">
                    <div className="flex items-start gap-3">
                      <svg
                        className="h-5 w-5 text-warning mt-0.5 flex-shrink-0"
                        fill="none"
                        stroke="currentColor"
                        viewBox="0 0 24 24"
                        aria-hidden="true"
                      >
                        <path
                          strokeLinecap="round"
                          strokeLinejoin="round"
                          strokeWidth={2}
                          d="M12 9v2m0 4h.01m-6.938 4h13.856c1.54 0 2.502-1.667 1.732-3L13.732 4c-.77-1.333-2.694-1.333-3.464 0L3.34 16c-.77 1.333.192 3 1.732 3z"
                        />
                      </svg>
                      <div className="flex-1">
                        <p className="font-medium text-warning-foreground">
                          <T>
                            <Var>{showApprovalDialog.step.approvalAction.label}</Var>
                          </T>
                        </p>
                        <p className="text-sm text-warning-foreground">
                          <T>
                            <Var>{showApprovalDialog.step.approvalAction.description}</Var>
                          </T>
                        </p>
                      </div>
                    </div>
                  </div>
                )}

                <Separator />

                <div className="space-y-3">
                  <label className="block">
                    <span className="block text-sm font-medium text-foreground mb-1">
                      <T>Rejection Reason (if rejecting)</T>
                    </span>
                    <textarea
                      value={rejectionReason}
                      onChange={(e) => setRejectionReason(e.target.value)}
                      rows={3}
                      className="w-full px-3 py-2 text-sm border border-border rounded-lg bg-background text-foreground focus:outline-none focus:ring-2 focus:ring-ring/50 focus:ring-inset focus:border-transparent"
                      placeholder={gt("Required if rejecting...")}
                    />
                  </label>
                </div>
              </div>

              <DialogFooter>
                <Button
                  variant="destructive"
                  onClick={() => handleApprovalAction("reject")}
                  disabled={!rejectionReason.trim() && showApprovalDialog?.step.requiresApproval}
                >
                  <T>Reject</T>
                </Button>
                <Button variant="default" onClick={() => handleApprovalAction("approve")}>
                  <T>Approve & Continue</T>
                </Button>
              </DialogFooter>
            </Fragment>
          )}
        </DialogContent>
      </Dialog>
    </div>
  );
}

// Universal Task Approval Bar - for cross-world approvals that appear at top/bottom of viewport
export function UniversalTaskApprovalBar({
  pendingApprovals,
  onApprove,
  onReject,
}: {
  pendingApprovals: Array<{
    plan: UniversalTaskPlan;
    step: UniversalTaskPlanStep;
    action: UniversalApprovalAction;
  }>;
  onApprove: (plan: UniversalTaskPlan, stepId: string) => void;
  onReject: (plan: UniversalTaskPlan, stepId: string, reason: string) => void;
}) {
  const gt = useGT();
  const [expanded, setExpanded] = useState(false);
  const [rejectionReasons, setRejectionReasons] = useState<Record<string, string>>({});
  if (pendingApprovals.length === 0) return null;

  const approval = pendingApprovals[0];
  if (!approval) return null;

  return (
    <div
      className={cn(
        "fixed bottom-0 left-0 right-0 z-50 transition-all duration-300",
        expanded ? "max-h-[60vh]" : "max-h-20",
      )}
      role="region"
      aria-label={gt("Universal task approvals")}
    >
      <div
        className={cn(
          "mx-auto max-w-4xl rounded-t-2xl border border-warning/50 bg-warning-surface backdrop-blur-lg shadow-2xl",
          "overflow-hidden",
        )}
      >
        {/* Collapsed Bar */}
        <button
          onClick={() => setExpanded(!expanded)}
          className="w-full p-4 flex items-center justify-between gap-4"
          aria-expanded={expanded}
        >
          <div className="flex items-center gap-3 flex-1 min-w-0">
            <div
              className="flex-shrink-0 flex h-10 w-10 items-center justify-center rounded-lg bg-warning text-primary-foreground"
              aria-hidden="true"
            >
              <svg className="h-5 w-5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                <path
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  strokeWidth={2}
                  d="M9 12l2 2 4-4m5.618-4.016A11.955 11.955 0 0112 2.944a11.955 11.955 0 01-8.618 3.04A12.02 12.02 0 003 9c0 5.591 3.824 10.29 9 11.622 5.176-1.332 9-6.03 9-11.622 0-1.042-.133-2.052-.382-3.016z"
                />
              </svg>
            </div>
            <div className="min-w-0">
              <p className="font-semibold text-warning-foreground truncate">
                <T>
                  Approval Required: <Var>{approval.step.title}</Var>
                </T>
              </p>
              <p className="text-sm text-warning-foreground truncate">
                <T>
                  Plan: <Var>{approval.plan.goal}</Var> • Worlds:{" "}
                  <Var>{approval.plan.involvedWorlds.join(", ")}</Var>
                </T>
              </p>
            </div>
            {pendingApprovals.length > 1 && (
              <Badge variant="default" className="flex-shrink-0">
                <T>
                  +<Var>{pendingApprovals.length - 1}</Var> more
                </T>
              </Badge>
            )}
          </div>
          <div className="flex items-center gap-2 flex-shrink-0">
            <Button
              variant="destructive"
              size="sm"
              onClick={(e) => {
                e.stopPropagation();
                onReject(approval.plan, approval.step.id, "");
              }}
            >
              <T>Reject</T>
            </Button>
            <Button
              variant="default"
              size="sm"
              onClick={(e) => {
                e.stopPropagation();
                onApprove(approval.plan, approval.step.id);
              }}
            >
              <T>Approve</T>
            </Button>
            <svg
              className={cn("h-5 w-5 text-warning transition-transform", expanded && "rotate-180")}
              fill="none"
              stroke="currentColor"
              viewBox="0 0 24 24"
              aria-hidden="true"
            >
              <path
                strokeLinecap="round"
                strokeLinejoin="round"
                strokeWidth={2}
                d="M19 9l-7 7-7-7"
              />
            </svg>
          </div>
        </button>

        {/* Expanded Details */}
        {expanded && (
          <div className="px-4 pb-4 space-y-4 max-h-[calc(60vh-100px)] overflow-y-auto">
            {pendingApprovals.map((approval) => (
              <Card key={approval.step.id} variant="warning">
                <CardHeader>
                  <div className="flex items-start justify-between gap-4">
                    <div>
                      <CardTitle size="base">
                        <T>
                          <Var>{approval.step.title}</Var>
                        </T>
                      </CardTitle>
                      <p className="text-sm text-muted-foreground">
                        <T>
                          <Var>{approval.step.description}</Var>
                        </T>
                      </p>
                    </div>
                    <Badge variant="outline">
                      <T>
                        <Var>{approval.step.kind}</Var>
                      </T>
                    </Badge>
                  </div>
                </CardHeader>
                <CardContent variant="spaced">
                  <div className="grid grid-cols-2 gap-2 text-sm">
                    <div>
                      <span className="text-muted-foreground">
                        <T>World:</T>
                      </span>{" "}
                      <Badge variant="secondary">
                        <T>
                          <Var>{approval.step.world}</Var>
                        </T>
                      </Badge>
                    </div>
                    <div>
                      <span className="text-muted-foreground dark:text-muted-foreground">
                        <T>Involved:</T>
                      </span>{" "}
                      <div className="flex flex-wrap gap-1 mt-1">
                        {approval.step.involvedWorlds.map((w) => (
                          <Badge key={w} variant="outline">
                            <T>
                              <Var>{w}</Var>
                            </T>
                          </Badge>
                        ))}
                      </div>
                    </div>
                    <div>
                      <span className="text-muted-foreground dark:text-muted-foreground">
                        <T>Order:</T>
                      </span>{" "}
                      <span className="font-medium">
                        <T>
                          <Var>{approval.step.order}</Var>
                        </T>
                      </span>
                    </div>
                    <div>
                      <span className="text-muted-foreground dark:text-muted-foreground">
                        <T>Depends On:</T>
                      </span>{" "}
                      <span className="font-medium">
                        <T>
                          {approval.step.dependsOn.length > 0
                            ? approval.step.dependsOn.join(", ")
                            : "None"}
                        </T>
                      </span>
                    </div>
                  </div>

                  {approval.action && (
                    <div className="p-3 bg-secondary/50 dark:bg-muted/30 border border-border/50 dark:border-border/50 rounded-lg">
                      <p className="font-medium text-foreground dark:text-foreground">
                        <T>
                          <Var>{approval.action.label}</Var>
                        </T>
                      </p>
                      <p className="text-sm text-foreground dark:text-foreground">
                        <T>
                          <Var>{approval.action.description}</Var>
                        </T>
                      </p>
                    </div>
                  )}

                  <div className="pt-2">
                    <label className="block text-sm font-medium text-foreground dark:text-muted-foreground mb-1">
                      <T>Rejection Reason</T>
                    </label>
                    <textarea
                      value={rejectionReasons[approval.step.id] || ""}
                      onChange={(e) =>
                        setRejectionReasons((prev) => ({
                          ...prev,
                          [approval.step.id]: e.target.value,
                        }))
                      }
                      rows={2}
                      className="w-full px-3 py-2 text-sm border border-border dark:border-border rounded-lg bg-background dark:bg-muted focus:outline-none focus:ring-2 focus:ring-accent/50 focus:ring-inset"
                      placeholder={gt("Required for rejection...")}
                    />
                  </div>

                  <div className="flex justify-end gap-2 pt-2">
                    <Button
                      variant="destructive"
                      size="sm"
                      onClick={() =>
                        onReject(
                          approval.plan,
                          approval.step.id,
                          rejectionReasons[approval.step.id] || "",
                        )
                      }
                      disabled={
                        !rejectionReasons[approval.step.id]?.trim() &&
                        approval.step.requiresApproval
                      }
                    >
                      <T>Reject</T>
                    </Button>
                    <Button
                      variant="default"
                      size="sm"
                      onClick={() => onApprove(approval.plan, approval.step.id)}
                    >
                      <T>Approve</T>
                    </Button>
                  </div>
                </CardContent>
              </Card>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
