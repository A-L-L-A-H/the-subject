import "vite-plus/test/config";
import type { UserConfig } from "vite-plus";
import * as NodeURL from "node:url";

/** Shared test file/directory exclusions used by root and package configs. */
export const TEST_EXCLUDE = [
  "**/.repos/**",
  "**/.thesubject/**",
  "**/.subject/**",
  "**/node_modules/**",
  "**/dist/**",
  "**/dist-electron/**",
  "**/.{idea,git,cache,output,temp}/**",
];

/** Directories whose tests belong to a package's own test config. */
export const TEST_CONFIG_PACKAGES = [
  "apps/desktop",
  "apps/mobile",
  "apps/server",
  "apps/web",
  "packages/client-runtime",
];

/** Shared test configuration used by root and package configs. */
export const sharedTestConfig = {
  environment: "node",
  // Fixture subprocesses must not inherit the outer task runner's cache policy.
  env: { VP_REMOTE_CACHE: "off", VP_REMOTE_CACHE_URL: "" },
  exclude: TEST_EXCLUDE,
  hookTimeout: 60_000,
  testTimeout: 60_000,
  allowOnly: !process.env.CI,
  // Flaky tests are fixed, not retried.
  retry: 0,
  // Use threads pool instead of forks to avoid Node 24 + vitest 5.1.1 incompatibility
  // (child.channel?.unref is not a function in forks pool)
  pool: "threads",
  fakeTimers: {
    toFake: [
      "setTimeout",
      "clearTimeout",
      "setInterval",
      "clearInterval",
      "setImmediate",
      "clearImmediate",
      "Date",
      "performance",
      "requestAnimationFrame",
      "cancelAnimationFrame",
      "requestIdleCallback",
      "cancelIdleCallback",
    ],
  },
  // @effect/vitest re-exports Vite Plus's test API. Packages with a local
  // @effect/vitest install otherwise load a second Vitest instance and fail
  // during test collection with an uninitialized runner.
  server: {
    deps: {
      inline: ["@effect/vitest", "vite-plus"],
    },
  },
  setupFiles: [
    NodeURL.fileURLToPath(new URL("../../shared/src/testing/longTempDir.ts", import.meta.url)),
    NodeURL.fileURLToPath(new URL("../../shared/src/testing/providerEnv.ts", import.meta.url)),
    NodeURL.fileURLToPath(new URL("../../shared/src/testing/gitEnv.ts", import.meta.url)),
  ],
} satisfies NonNullable<UserConfig["test"]>;

/** Restricted import paths for eslint/no-restricted-imports rule. */
export const RESTRICTED_IMPORT_PATHS = [
  {
    name: "react-native",
    importNames: ["FlatList"],
    message:
      "Use LegendList from @legendapp/list/react-native, with renderScrollComponent={NativeScrollView} in a screen. Pass whatever renderItem reads through extraData: rows only re-render when their item or extraData changes.",
  },
  {
    name: "@thesubject/client-runtime",
    message:
      "Import from an explicit @thesubject/client-runtime/* subpath. The package has no root export.",
  },
  {
    name: "@pierre/diffs/react",
    importNames: ["CodeView"],
    message: "Use StyledDiffCodeView so web diff surfaces share styling and virtualized geometry.",
  },
  {
    name: "react-native-screens",
    importNames: ["ScrollViewMarker"],
    message:
      "Use NativeScrollViewMarker or NativeScrollView (src/native/NativeScrollViewMarker.tsx): they carry the header's scroll-edge blur under the Duo's vertical bar.",
  },
  {
    name: "react-native",
    importNames: ["RefreshControl"],
    message:
      "Use RefreshControl from src/components/ui/RefreshControl: Android bottom sheets own the pull at the top, so it steps aside there.",
  },
];

/** Restricted UI variant patterns for eslint/no-restricted-imports rule. */
export const RESTRICTED_UI_VARIANT_PATTERNS = [
  {
    group: ["**/components/ui/*", "**/ui/*", "./ui/*"],
    importNames: ["buttonVariants", "toggleVariants", "badgeVariants", "selectTriggerVariants"],
    message:
      "Render the components/ui export instead of borrowing its class recipe (render={<Button …/>}, SelectButton, ToggleGroup).",
  },
];

/** Restricted PR glyph imports from lucide-react. */
export const RESTRICTED_PULL_REQUEST_GLYPH_IMPORTS = {
  name: "lucide-react",
  importNames: [
    "GitMerge",
    "GitMergeIcon",
    "GitPullRequest",
    "GitPullRequestIcon",
    "GitPullRequestArrow",
    "GitPullRequestArrowIcon",
    "GitPullRequestClosed",
    "GitPullRequestClosedIcon",
    "GitPullRequestDraft",
    "GitPullRequestDraftIcon",
    "GitPullRequestCreate",
    "GitPullRequestCreateIcon",
    "GitPullRequestCreateArrow",
    "GitPullRequestCreateArrowIcon",
  ],
  message:
    "Pick a glyph by meaning from PullRequestGlyph in apps/web/src/components/pullRequest/pullRequestIcons.tsx so every surface draws the same pull request the same way.",
};
