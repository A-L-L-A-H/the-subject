import { T, Var } from "gt-react";
import { cn } from "~/lib/utils";
import { WorldId, type WorldDefinition } from "@thesubject/contracts/worlds";

interface WorldCardProps {
  world: WorldDefinition;
  onSelect: (worldId: WorldId) => void;
  isActive?: boolean;
}

const WORLD_COLOR_CLASSES: Record<WorldId, string> = {
  moonwitness: "bg-info/10 border-info/20 text-info",
  arsy: "bg-success/10 border-success/20 text-success",
  "human-pen": "bg-warning/10 border-warning/20 text-warning",
  sidra: "bg-accent/10 border-accent/20 text-accent-foreground",
  "rocksoul-dx": "bg-muted/10 border-border/20 text-muted-foreground",
  crayon: "bg-error/10 border-error/20 text-error",
  "sin-can": "bg-warning/10 border-warning/20 text-warning",
  mythos: "bg-info/10 border-info/20 text-info",
  "angel-with-shotgun": "bg-error/10 border-error/20 text-error",
};

const WORLD_EMBLEMS: Record<WorldId, React.ReactNode> = {
  moonwitness: (
    <svg viewBox="0 0 64 64" fill="none" xmlns="http://www.w3.org/2000/svg" aria-hidden="true">
      <circle cx="32" cy="32" r="28" stroke="currentColor" strokeWidth="2" opacity="0.3" />
      <path
        d="M32 12 C44 12 52 20 52 32 C52 44 44 52 32 52 C20 52 12 44 12 32 C12 20 20 12 32 12"
        stroke="currentColor"
        strokeWidth="2.5"
        fill="none"
      />
      <circle cx="32" cy="32" r="8" fill="currentColor" opacity="0.8" />
      <ellipse
        cx="32"
        cy="32"
        rx="16"
        ry="6"
        stroke="currentColor"
        strokeWidth="1.5"
        fill="none"
        transform="rotate(-20 32 32)"
      />
      <ellipse
        cx="32"
        cy="32"
        rx="14"
        ry="5"
        stroke="currentColor"
        strokeWidth="1"
        fill="none"
        transform="rotate(20 32 32)"
      />
    </svg>
  ),
  arsy: (
    <svg viewBox="0 0 64 64" fill="none" xmlns="http://www.w3.org/2000/svg" aria-hidden="true">
      <rect
        x="8"
        y="8"
        width="48"
        height="48"
        rx="6"
        stroke="currentColor"
        strokeWidth="2"
        fill="none"
      />
      <path
        d="M16 24 L32 16 L48 24"
        stroke="currentColor"
        strokeWidth="2.5"
        fill="none"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      <path
        d="M16 32 L32 40 L48 32"
        stroke="currentColor"
        strokeWidth="2.5"
        fill="none"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      <circle cx="32" cy="32" r="6" fill="currentColor" opacity="0.2" />
      <path
        d="M24 32 L30 38 L40 26"
        stroke="currentColor"
        strokeWidth="2"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  ),
  "human-pen": (
    <svg viewBox="0 0 64 64" fill="none" xmlns="http://www.w3.org/2000/svg" aria-hidden="true">
      <path
        d="M12 52 L32 12 L52 52"
        stroke="currentColor"
        strokeWidth="2"
        fill="none"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      <path d="M18 44 L46 44" stroke="currentColor" strokeWidth="2" strokeLinecap="round" />
      <path d="M32 12 L32 44" stroke="currentColor" strokeWidth="1.5" strokeDasharray="4 4" />
      <ellipse cx="32" cy="8" rx="6" ry="4" fill="currentColor" opacity="0.15" />
      <path d="M28 6 L36 6" stroke="currentColor" strokeWidth="2" strokeLinecap="round" />
      <path d="M32 2 L32 10" stroke="currentColor" strokeWidth="2" strokeLinecap="round" />
    </svg>
  ),
  sidra: (
    <svg viewBox="0 0 64 64" fill="none" xmlns="http://www.w3.org/2000/svg" aria-hidden="true">
      <path
        d="M32 6 C44 6 52 14 52 26 C52 38 44 46 32 46 C20 46 12 38 12 26 C12 14 20 6 32 6"
        stroke="currentColor"
        strokeWidth="2"
        fill="none"
      />
      <path d="M32 6 L32 46" stroke="currentColor" strokeWidth="1.5" strokeDasharray="3 3" />
      <circle cx="32" cy="26" r="10" fill="currentColor" opacity="0.1" />
      <path
        d="M22 26 L30 34 L42 18"
        stroke="currentColor"
        strokeWidth="2.5"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      <ellipse cx="32" cy="26" rx="14" ry="4" stroke="currentColor" strokeWidth="1" fill="none" />
    </svg>
  ),
  "rocksoul-dx": (
    <svg viewBox="0 0 64 64" fill="none" xmlns="http://www.w3.org/2000/svg" aria-hidden="true">
      <polygon
        points="32,4 56,16 56,48 32,60 8,48 8,16"
        stroke="currentColor"
        strokeWidth="2"
        fill="none"
      />
      <polygon
        points="32,14 48,24 48,44 32,54 16,44 16,24"
        stroke="currentColor"
        strokeWidth="1.5"
        fill="none"
        opacity="0.5"
      />
      <path d="M32 14 L32 54" stroke="currentColor" strokeWidth="2" strokeLinecap="round" />
      <path d="M16 24 L48 44" stroke="currentColor" strokeWidth="1.5" strokeDasharray="4 4" />
      <path d="M48 24 L16 44" stroke="currentColor" strokeWidth="1.5" strokeDasharray="4 4" />
      <circle cx="32" cy="34" r="4" fill="currentColor" opacity="0.8" />
    </svg>
  ),
  crayon: (
    <svg viewBox="0 0 64 64" fill="none" xmlns="http://www.w3.org/2000/svg" aria-hidden="true">
      <path
        d="M10 54 L18 18 L46 18 L54 54"
        stroke="currentColor"
        strokeWidth="2"
        fill="none"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      <path
        d="M18 18 L26 10 L38 10 L46 18"
        stroke="currentColor"
        strokeWidth="1.5"
        fill="none"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      <ellipse cx="32" cy="36" rx="14" ry="8" stroke="currentColor" strokeWidth="1.5" fill="none" />
      <path
        d="M24 36 L28 40 L40 28"
        stroke="currentColor"
        strokeWidth="2"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      <circle cx="20" cy="30" r="3" fill="currentColor" opacity="0.6" />
      <circle cx="44" cy="42" r="2" fill="currentColor" opacity="0.4" />
    </svg>
  ),
  "sin-can": (
    <svg viewBox="0 0 64 64" fill="none" xmlns="http://www.w3.org/2000/svg" aria-hidden="true">
      <circle cx="32" cy="32" r="26" stroke="currentColor" strokeWidth="2" fill="none" />
      <path
        d="M18 32 L32 18 L46 32 L32 46 Z"
        stroke="currentColor"
        strokeWidth="2.5"
        fill="none"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      <path d="M32 18 L32 46" stroke="currentColor" strokeWidth="1.5" strokeDasharray="4 4" />
      <path d="M18 32 L46 32" stroke="currentColor" strokeWidth="1.5" strokeDasharray="4 4" />
      <circle cx="32" cy="32" r="6" fill="currentColor" opacity="0.15" />
      <path
        d="M26 26 L30 30 L38 22"
        stroke="currentColor"
        strokeWidth="2"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  ),
  mythos: (
    <svg viewBox="0 0 64 64" fill="none" xmlns="http://www.w3.org/2000/svg" aria-hidden="true">
      <path
        d="M32 8 L54 26 L54 48 L32 56 L10 48 L10 26 Z"
        stroke="currentColor"
        strokeWidth="2"
        fill="none"
      />
      <path d="M32 8 L32 56" stroke="currentColor" strokeWidth="1.5" strokeDasharray="3 3" />
      <path d="M10 26 L54 26" stroke="currentColor" strokeWidth="1.5" strokeDasharray="3 3" />
      <path d="M10 48 L54 48" stroke="currentColor" strokeWidth="1.5" strokeDasharray="3 3" />
      <ellipse
        cx="32"
        cy="32"
        rx="14"
        ry="10"
        stroke="currentColor"
        strokeWidth="1.5"
        fill="none"
      />
      <path
        d="M24 32 L30 38 L40 26"
        stroke="currentColor"
        strokeWidth="2.5"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      <circle cx="32" cy="32" r="3" fill="currentColor" opacity="0.8" />
    </svg>
  ),
  "angel-with-shotgun": (
    <svg viewBox="0 0 64 64" fill="none" xmlns="http://www.w3.org/2000/svg" aria-hidden="true">
      <path
        d="M32 4 L44 16 L40 48 L24 48 L20 16 Z"
        stroke="currentColor"
        strokeWidth="2"
        fill="none"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      <path d="M32 4 L32 48" stroke="currentColor" strokeWidth="1.5" strokeDasharray="4 4" />
      <path d="M24 24 L40 24" stroke="currentColor" strokeWidth="1.5" strokeDasharray="4 4" />
      <ellipse cx="32" cy="16" rx="10" ry="6" stroke="currentColor" strokeWidth="1.5" fill="none" />
      <path
        d="M28 14 L32 18 L36 14"
        stroke="currentColor"
        strokeWidth="2"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      <path d="M32 18 L32 28" stroke="currentColor" strokeWidth="2" strokeLinecap="round" />
      <path d="M24 32 L20 40" stroke="currentColor" strokeWidth="2" strokeLinecap="round" />
      <path d="M40 32 L44 40" stroke="currentColor" strokeWidth="2" strokeLinecap="round" />
    </svg>
  ),
};

const WORLD_CATEGORIES: Record<WorldId, string> = {
  moonwitness: "knowledge",
  arsy: "technology",
  "human-pen": "scripture",
  sidra: "wisdom",
  "rocksoul-dx": "technology",
  crayon: "creative",
  "sin-can": "canon",
  mythos: "canon",
  "angel-with-shotgun": "society",
};

const WORLD_PRIMARY_ACTIVITIES: Record<WorldId, string[]> = {
  moonwitness: ["Research", "Synthesis", "Knowledge Graph"],
  arsy: ["Architecture", "Patterns", "Code Generation"],
  "human-pen": ["Authoring", "Translation", "Commentary"],
  sidra: ["Contemplation", "Counsel", "Integration"],
  "rocksoul-dx": ["DevX", "Tooling", "Workflows"],
  crayon: ["Creative Writing", "Worldbuilding", "Narrative Design"],
  "sin-can": ["Canon Navigation", "Doctrinal Analysis", "Comparative Study"],
  mythos: ["Mythic Analysis", "Archetypal Mapping", "Symbolic Interpretation"],
  "angel-with-shotgun": ["Justice Review", "Ethical Deliberation", "Community Governance"],
};

export function WorldCard({ world, onSelect, isActive = false }: WorldCardProps) {
  const Emblem = WORLD_EMBLEMS[world.id];
  const colorClass = WORLD_COLOR_CLASSES[world.id];
  const category = WORLD_CATEGORIES[world.id];
  const activities = WORLD_PRIMARY_ACTIVITIES[world.id];

  return (
    <button
      onClick={() => onSelect(world.id)}
      className={cn(
        "relative group w-full p-5 rounded-2xl border-2 transition-all duration-300",
        "hover:shadow-xl hover:-translate-y-1",
        "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-offset-2 focus-visible:ring-ring focus-visible:ring-inset",
        isActive
          ? "ring-2 ring-ring ring-offset-2 ring-inset shadow-lg -translate-y-0.5"
          : "hover:border-border/50",
        colorClass,
      )}
      aria-pressed={isActive}
    >
      <div className="absolute top-4 right-4 opacity-0 group-hover:opacity-100 transition-opacity">
        <span className="px-2 py-1 text-xs font-medium rounded-full bg-card text-card-foreground border border-border">
          <T>{category}</T>
        </span>
      </div>

      <div className="mb-4 flex h-16 w-16 items-center justify-center rounded-xl bg-muted/50">
        <span className="text-3xl" aria-hidden="true">
          {Emblem}
        </span>
      </div>

      <h3 className="mb-2 text-lg font-semibold text-foreground">
        <T>
          <Var>{world.name}</Var>
        </T>
      </h3>

      <p className="mb-4 text-sm text-muted-foreground line-clamp-2">
        <T>
          <Var>{world.description}</Var>
        </T>
      </p>

      <div className="flex flex-wrap gap-1.5">
        {activities.map((activity) => (
          <span
            key={activity}
            className="px-2 py-0.5 text-xs font-medium rounded bg-muted text-muted-foreground"
          >
            <T>{activity}</T>
          </span>
        ))}
      </div>

      <div className="mt-4 flex items-center justify-between pt-3 border-t border-border">
        <span className="text-xs font-medium text-muted-foreground">
          <T>Enter World</T>
        </span>
        <svg
          className="h-5 w-5 text-muted-foreground group-hover:text-foreground transition-colors"
          fill="none"
          stroke="currentColor"
          viewBox="0 0 24 24"
          aria-hidden="true"
        >
          <path
            strokeLinecap="round"
            strokeLinejoin="round"
            strokeWidth={2}
            d="M17 8l4 4m0 0l-4 4m4-4H3"
          />
        </svg>
      </div>

      {isActive && (
        <div
          className="absolute inset-0 rounded-2xl border-2 border-border/50 pointer-events-none"
          aria-hidden="true"
        />
      )}
    </button>
  );
}
