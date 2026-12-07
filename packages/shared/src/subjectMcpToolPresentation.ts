export type SubjectMcpToolLogo = "subject-code";

export interface SubjectMcpToolPresentation {
  readonly displayName: string;
  readonly logo: SubjectMcpToolLogo;
}

export type SubjectMcpToolSummaryAction =
  | "capabilities"
  | "delegate"
  | "task-status"
  | "task-cancel"
  | "schedule-run"
  | "schedule-create"
  | "schedule-list"
  | "schedule-update"
  | "schedule-delete"
  | "thread-create"
  | "thread-list"
  | "thread-read"
  | "thread-send"
  | "thread-wait"
  | "thread-interrupt"
  | "workflow-stop"
  | "background-wait"
  | "thread-configuration"
  | "thread-configure"
  | "thread-fork"
  | "thread-merge"
  | "thread-search"
  | "thread-transfers"
  | "thread-organize"
  | "thread-update"
  | "queue-list"
  | "queue-read"
  | "queue-edit"
  | "queue-cancel"
  | "queue-reorder"
  | "queue-steer"
  | "question-list"
  | "question-read"
  | "question-respond"
  | "secret-request"
  | "worktree-handoff"
  | "worktree-list"
  | "worktree-status"
  | "project-list"
  | "project-read"
  | "project-create"
  | "project-update"
  | "project-delete"
  | "project-clone"
  | "environment-read"
  | "environment-links"
  | "environment-link"
  | "environment-unlink"
  | "environment-update"
  | "theme-read"
  | "theme-set"
  | "attachment-prepare"
  | "attachment-discard"
  | "attachment-send"
  | "link-pr"
  | "unlink-pr"
  | "list-prs"
  | "watch-pr"
  | "unwatch-pr"
  | "write-pr-guides"
  | "read-pr-guide"
  | "list-issues"
  | "read-issue"
  | "create-issue"
  | "comment-issue"
  | "set-issue-state"
  | "link-issue"
  | "unlink-issue"
  | "list-thread-issues"
  | "read-pr"
  | "list-repo-prs"
  | "create-pr"
  | "update-pr"
  | "respond-pr"
  | "merge-pr"
  | "review-pr"
  | "ci-logs"
  | "ci-rerun"
  | "browser"
  | "device"
  | "html-preview"
  | "html-render"
  | "send-to-user";

export interface SubjectMcpToolDefinition {
  readonly displayName: string;
  readonly labels: readonly [action: string, running: string, completed: string, detail: string];
  readonly icon: "subject-code" | "browser" | "device" | "pull-request";
  readonly summaryAction: SubjectMcpToolSummaryAction;
}

function tool(
  labels: SubjectMcpToolDefinition["labels"],
  summaryAction: SubjectMcpToolSummaryAction,
  icon: SubjectMcpToolDefinition["icon"] = "subject-code",
  displayName = `${labels[0]} ${labels[3]}`,
): SubjectMcpToolDefinition {
  return { displayName, labels, icon, summaryAction };
}

// Codex registers "subject-code-direct" for Subject tools kept out of Code Mode.
const SUBJECT_MCP_SERVER_ALIASES = new Set([
  "subject-code",
  "subject_code",
  "subjectcode",
  "subject-code-direct",
  "subject_code_direct",
  // Legacy aliases for backward compatibility
  "thesubject-code",
  "t3_code",
  "t3code",
  "thesubject-code-direct",
  "t3_code_direct",
]);

const SUBJECT_MCP_TOOLS: Readonly<Record<string, SubjectMcpToolDefinition>> = {
  link_pull_request: tool(
    ["Link", "Linking", "Linked", "a pull request"],
    "link-pr",
    "pull-request",
  ),
  link_pull_requests: tool(
    ["Link", "Linking", "Linked", "pull requests"],
    "link-pr",
    "pull-request",
  ),
  unlink_pull_request: tool(
    ["Unlink", "Unlinking", "Unlinked", "a pull request"],
    "unlink-pr",
    "pull-request",
  ),
  unlink_pull_requests: tool(
    ["Unlink", "Unlinking", "Unlinked", "pull requests by state"],
    "unlink-pr",
    "pull-request",
  ),
  list_thread_pull_requests: tool(
    ["Check", "Checking", "Checked", "linked pull requests"],
    "list-prs",
    "pull-request",
  ),
  watch_pull_request: tool(
    ["Watch", "Watching", "Watching", "a pull request"],
    "watch-pr",
    "pull-request",
  ),
  unwatch_pull_request: tool(
    ["Stop watching", "Unwatching", "Stopped watching", "a pull request"],
    "unwatch-pr",
    "pull-request",
  ),
  write_pull_request_guides: tool(
    ["Write", "Writing", "Started writing", "review guides"],
    "write-pr-guides",
    "pull-request",
  ),
  read_pull_request_guide: tool(
    ["Read", "Reading", "Read", "a review guide"],
    "read-pr-guide",
    "pull-request",
  ),
  list_issues: tool(["List", "Listing", "Listed", "issues"], "list-issues"),
  read_issue: tool(["Read", "Reading", "Read", "an issue"], "read-issue"),
  create_issue: tool(["File", "Filing", "Filed", "an issue"], "create-issue"),
  comment_on_issue: tool(
    ["Comment on", "Commenting on", "Commented on", "an issue"],
    "comment-issue",
  ),
  set_issue_state: tool(["Change", "Changing", "Changed", "an issue's state"], "set-issue-state"),
  link_issue: tool(["Link", "Linking", "Linked", "an issue"], "link-issue"),
  unlink_issue: tool(["Unlink", "Unlinking", "Unlinked", "an issue"], "unlink-issue"),
  list_thread_issues: tool(["Check", "Checking", "Checked", "linked issues"], "list-thread-issues"),
  pull_request_read: tool(["Read", "Reading", "Read", "a pull request"], "read-pr", "pull-request"),
  pull_request_list: tool(
    ["List", "Listing", "Listed", "pull requests"],
    "list-repo-prs",
    "pull-request",
  ),
  pull_request_create: tool(
    ["Open", "Opening", "Opened", "a pull request"],
    "create-pr",
    "pull-request",
  ),
  pull_request_update: tool(
    ["Update", "Updating", "Updated", "a pull request"],
    "update-pr",
    "pull-request",
  ),
  pull_request_respond: tool(
    ["Respond", "Responding", "Responded", "on a pull request"],
    "respond-pr",
    "pull-request",
  ),
  pull_request_review: tool(
    ["Review", "Reviewing", "Reviewed", "a pull request"],
    "review-pr",
    "pull-request",
  ),
  ci_logs: tool(["Read", "Reading", "Read", "CI logs"], "ci-logs", "pull-request"),
  ci_rerun: tool(["Re-run", "Re-running", "Re-ran", "CI"], "ci-rerun", "pull-request"),
  pull_request_merge: tool(
    ["Merge", "Merging", "Merged", "a pull request"],
    "merge-pr",
    "pull-request",
  ),
  orchestrator_capabilities: tool(
    ["Get", "Getting", "Got", "orchestration capabilities"],
    "capabilities",
  ),
  delegate_task: tool(["Delegate", "Delegating", "Delegated", "a child task"], "delegate"),
  task_status: tool(["Get", "Getting", "Got", "delegated task status"], "task-status"),
  task_cancel: tool(
    ["Cancel", "Canceling", "Requested cancellation of", "a delegated task"],
    "task-cancel",
  ),
  schedule_task: tool(["Schedule", "Scheduling", "Scheduled", "a task"], "schedule-create"),
  list_scheduled_tasks: tool(["List", "Listing", "Listed", "scheduled tasks"], "schedule-list"),
  update_scheduled_task: tool(
    ["Update", "Updating", "Updated", "a scheduled task"],
    "schedule-update",
  ),
  delete_scheduled_task: tool(
    ["Delete", "Deleting", "Requested deletion of", "a scheduled task"],
    "schedule-delete",
  ),
  request_secret: tool(["Ask for", "Asking for", "Asked for", "a secret"], "secret-request"),
  create_threads: tool(["Create", "Creating", "Created", "T3 threads"], "thread-create"),
  subject_thread_start: tool(["Start", "Starting", "Started", "a T3 thread"], "thread-create"),
  subject_thread_list: tool(["List", "Listing", "Listed", "T3 threads"], "thread-list"),
  subject_thread_read: tool(["Read", "Reading", "Read", "a T3 thread"], "thread-read"),
  subject_thread_send: tool(["Send", "Sending", "Sent", "to a T3 thread"], "thread-send"),
  subject_thread_wait: tool(["Wait", "Waiting", "Waited", "for a T3 thread"], "thread-wait"),
  subject_workflow_stop: tool(
    ["Stop", "Stopping", "Requested a stop for", "a workflow"],
    "workflow-stop",
  ),
  subject_background_wait: tool(
    ["Update", "Updating", "Updated", "background waits"],
    "background-wait",
  ),
  subject_thread_interrupt: tool(
    ["Interrupt", "Interrupting", "Requested an interrupt of", "a T3 thread"],
    "thread-interrupt",
  ),
  subject_worktree_handoff: tool(
    ["Hand off", "Handing off", "Handed off", "thread to a git worktree"],
    "worktree-handoff",
  ),
  subject_worktree_status: tool(
    ["Get", "Getting", "Got", "thread worktree status"],
    "worktree-status",
  ),
  preview_status: tool(["Get", "Getting", "Got", "preview browser status"], "browser", "browser"),
  preview_open: tool(
    ["Open", "Opening", "Opened", "a page in the preview browser"],
    "browser",
    "browser",
  ),
  preview_navigate: tool(
    ["Navigate", "Navigating", "Navigated", "the preview browser"],
    "browser",
    "browser",
  ),
  preview_dialog: tool(
    ["Respond", "Responding", "Responded", "to a preview browser dialog"],
    "browser",
    "browser",
  ),
  preview_snapshot: tool(
    ["Take a snapshot of", "Taking a snapshot of", "Took a snapshot of", "the preview page"],
    "browser",
    "browser",
    "Snapshot the preview page",
  ),
  preview_act: tool(["Use", "Using", "Used", "the preview browser"], "browser", "browser"),
  preview_click: tool(
    ["Click", "Clicking", "Clicked", "in the preview browser"],
    "browser",
    "browser",
  ),
  preview_press: tool(
    ["Press", "Pressing", "Pressed", "a key in the preview browser"],
    "browser",
    "browser",
  ),
  preview_type: tool(["Type", "Typing", "Typed", "in the preview browser"], "browser", "browser"),
  preview_hover: tool(
    ["Hover", "Hovering", "Hovered", "in the preview browser"],
    "browser",
    "browser",
  ),
  preview_select: tool(
    ["Choose", "Choosing", "Chose", "an option in the preview browser"],
    "browser",
    "browser",
  ),
  preview_drag: tool(
    ["Drag", "Dragging", "Dragged", "in the preview browser"],
    "browser",
    "browser",
  ),
  preview_upload: tool(
    ["Upload", "Uploading", "Uploaded", "files to the preview browser"],
    "browser",
    "browser",
  ),
  preview_scroll: tool(
    ["Scroll", "Scrolling", "Scrolled", "the preview browser"],
    "browser",
    "browser",
  ),
  preview_resize: tool(
    ["Resize", "Resizing", "Resized", "the preview browser"],
    "browser",
    "browser",
  ),
  preview_evaluate: tool(
    ["Evaluate", "Evaluating", "Evaluated", "script in the preview browser"],
    "browser",
    "browser",
  ),
  preview_wait_for: tool(
    ["Wait", "Waiting", "Waited", "for the preview page"],
    "browser",
    "browser",
  ),
  preview_set_appearance: tool(
    ["Set", "Setting", "Set", "preview browser appearance"],
    "browser",
    "browser",
  ),
  preview_recording_start: tool(
    ["Start", "Starting", "Started", "recording the preview browser"],
    "browser",
    "browser",
  ),
  preview_recording_stop: tool(
    ["Stop", "Stopping", "Stopped", "recording the preview browser"],
    "browser",
    "browser",
  ),
  device_list: tool(["List", "Listing", "Listed", "simulators and emulators"], "device", "device"),
  device_open: tool(
    ["Open", "Opening", "Opened", "a device in the Device panel"],
    "device",
    "device",
  ),
  device_screenshot: tool(
    ["Take a screenshot of", "Taking a screenshot of", "Took a screenshot of", "the device"],
    "device",
    "device",
  ),
  device_close: tool(["Close", "Closing", "Closed", "a device"], "device", "device"),
  run_scheduled_task_now: tool(
    ["Run", "Running", "Requested a run of", "a scheduled task"],
    "schedule-run",
  ),
  t3_queue: tool(["Manage", "Managing", "Managed", "queued messages"], "queue-edit"),
  t3_pending_request: tool(
    ["Handle", "Handling", "Handled", "pending questions"],
    "question-respond",
  ),
  t3_workflow: tool(["Use", "Using", "Used", "workflow runs"], "thread-send"),
  t3_submit_output: tool(["Submit", "Submitting", "Submitted", "the result"], "thread-send"),
  subject_queue_list: tool(["List", "Listing", "Listed", "queued messages"], "queue-list"),
  subject_queue_read: tool(["Read", "Reading", "Read", "a queued message"], "queue-read"),
  subject_queue_edit: tool(["Edit", "Editing", "Edited", "a queued message"], "queue-edit"),
  subject_queue_cancel: tool(
    ["Cancel", "Canceling", "Requested cancellation of", "a queued run"],
    "queue-cancel",
  ),
  subject_queue_reorder: tool(
    ["Reorder", "Reordering", "Reordered", "a queued run"],
    "queue-reorder",
  ),
  subject_queue_promote_to_steer: tool(
    ["Steer with", "Steering with", "Requested steering with", "a queued message"],
    "queue-steer",
  ),
  subject_pending_request_list: tool(
    ["List", "Listing", "Listed", "pending questions"],
    "question-list",
  ),
  subject_pending_request_read: tool(
    ["Read", "Reading", "Read", "pending questions"],
    "question-read",
  ),
  subject_pending_request_respond: tool(
    ["Answer", "Answering", "Answered", "pending questions"],
    "question-respond",
  ),
  subject_thread_configuration: tool(
    ["Read", "Reading", "Read", "thread configuration"],
    "thread-configuration",
  ),
  subject_thread_configure: tool(
    ["Use", "Using", "Used", "thread model settings"],
    "thread-configure",
  ),
  subject_thread_transfer: tool(["Use", "Using", "Used", "thread transfers"], "thread-fork"),
  subject_thread_fork: tool(
    ["Fork", "Forking", "Requested a fork of", "this thread"],
    "thread-fork",
  ),
  subject_thread_merge_back: tool(
    ["Merge", "Merging", "Requested a merge of", "thread context"],
    "thread-merge",
  ),
  subject_thread_search: tool(
    ["Search", "Searching", "Searched", "thread content"],
    "thread-search",
  ),
  subject_thread_transfers: tool(
    ["Read", "Reading", "Read", "thread transfers"],
    "thread-transfers",
  ),
  subject_thread_organize: tool(
    ["Organize", "Organizing", "Organized", "a thread"],
    "thread-organize",
  ),
  subject_thread_update: tool(
    ["Update", "Updating", "Updated", "T3 thread metadata"],
    "thread-update",
  ),
  subject_worktree_list: tool(["List", "Listing", "Listed", "workspace branches"], "worktree-list"),
  subject_preview_list: tool(["List", "Listing", "Listed", "preview tabs"], "browser", "browser"),
  subject_preview_close: tool(
    ["Close", "Closing", "Closed", "a preview tab"],
    "browser",
    "browser",
  ),
  subject_environment_read: tool(
    ["Read", "Reading", "Read", "environment preferences"],
    "environment-read",
  ),
  subject_thread_handoff: tool(
    ["Ask", "Asking", "Asked", "to move this thread to another environment"],
    "thread-update",
  ),
  subject_environment_links: tool(
    ["List", "Listing", "Listed", "linked environments"],
    "environment-links",
  ),
  subject_environment_link: tool(
    ["Ask to link", "Asking to link", "Asked to link", "an environment"],
    "environment-link",
  ),
  subject_environment_unlink: tool(
    ["Forget", "Forgetting", "Forgot", "a linked environment"],
    "environment-unlink",
  ),
  subject_environment_preferences_update: tool(
    ["Update", "Updating", "Updated", "environment preferences"],
    "environment-update",
  ),
  subject_theme_read: tool(["Read", "Reading", "Read", "themes"], "theme-read"),
  subject_theme_set: tool(["Set", "Setting", "Set", "the theme"], "theme-set"),
  subject_thread_launch: tool(
    ["Launch", "Launching", "Launched", "a project thread"],
    "thread-create",
  ),
  subject_thread_import: tool(
    ["Import", "Importing", "Imported", "a thread from another environment"],
    "thread-create",
  ),
  subject_project_list: tool(["List", "Listing", "Listed", "projects"], "project-list"),
  subject_project_read: tool(["Read", "Reading", "Read", "a project"], "project-read"),
  subject_project_create: tool(
    ["Register", "Registering", "Registered", "a project"],
    "project-create",
  ),
  subject_project_update: tool(["Update", "Updating", "Updated", "a project"], "project-update"),
  subject_project_delete: tool(["Delete", "Deleting", "Deleted", "a project"], "project-delete"),
  subject_project_clone: tool(["Clone", "Cloning", "Cloned", "a repository"], "project-clone"),
  subject_attachment_prepare_upload: tool(
    ["Prepare", "Preparing", "Prepared", "an attachment upload"],
    "attachment-prepare",
  ),
  subject_attachment_discard: tool(
    ["Discard", "Discarding", "Discarded", "a pending attachment"],
    "attachment-discard",
  ),
  subject_thread_send_attachments: tool(
    ["Send", "Sending", "Sent", "attachments"],
    "attachment-send",
  ),
  html_preview: tool(["Preview", "Previewing", "Previewed", "an HTML page"], "html-preview"),
  html_render: tool(["Render", "Rendering", "Rendered", "an HTML page"], "html-render"),
  send_to_user: tool(["Send", "Sending", "Sent", "a message"], "send-to-user"),
};

export const SUBJECT_MCP_TOOL_NAMES: ReadonlySet<string> = new Set(Object.keys(SUBJECT_MCP_TOOLS));

// Backward compatibility: legacy t3_* tool names map to canonical subject_* names
const LEGACY_TO_CANONICAL_TOOL_NAMES: ReadonlyMap<string, string> = new Map([
  ["t3_thread_start", "subject_thread_start"],
  ["t3_thread_list", "subject_thread_list"],
  ["t3_thread_read", "subject_thread_read"],
  ["t3_thread_send", "subject_thread_send"],
  ["t3_thread_wait", "subject_thread_wait"],
  ["t3_workflow_stop", "subject_workflow_stop"],
  ["t3_background_wait", "subject_background_wait"],
  ["t3_thread_interrupt", "subject_thread_interrupt"],
  ["t3_worktree_handoff", "subject_worktree_handoff"],
  ["t3_worktree_status", "subject_worktree_status"],
  ["t3_preview_list", "subject_preview_list"],
  ["t3_preview_close", "subject_preview_close"],
  ["t3_environment_read", "subject_environment_read"],
  ["t3_thread_handoff", "subject_thread_handoff"],
  ["t3_environment_links", "subject_environment_links"],
  ["t3_environment_link", "subject_environment_link"],
  ["t3_environment_unlink", "subject_environment_unlink"],
  ["t3_environment_preferences_update", "subject_environment_preferences_update"],
  ["t3_theme_read", "subject_theme_read"],
  ["t3_theme_set", "subject_theme_set"],
  ["t3_thread_launch", "subject_thread_launch"],
  ["t3_thread_import", "subject_thread_import"],
  ["t3_project_list", "subject_project_list"],
  ["t3_project_read", "subject_project_read"],
  ["t3_project_create", "subject_project_create"],
  ["t3_project_update", "subject_project_update"],
  ["t3_project_delete", "subject_project_delete"],
  ["t3_project_clone", "subject_project_clone"],
  ["t3_attachment_prepare_upload", "subject_attachment_prepare_upload"],
  ["t3_attachment_discard", "subject_attachment_discard"],
  ["t3_thread_send_attachments", "subject_thread_send_attachments"],
  ["t3_queue", "subject_queue"],
  ["t3_pending_request", "subject_pending_request"],
  ["t3_workflow", "subject_workflow"],
  ["t3_queue", "subject_queue"],
  ["t3_submit_output", "subject_submit_output"],
  ["t3_queue_list", "subject_queue_list"],
  ["t3_queue_read", "subject_queue_read"],
  ["t3_queue_edit", "subject_queue_edit"],
  ["t3_queue_cancel", "subject_queue_cancel"],
  ["t3_queue_reorder", "subject_queue_reorder"],
  ["t3_queue_promote_to_steer", "subject_queue_promote_to_steer"],
  ["t3_pending_request_list", "subject_pending_request_list"],
  ["t3_pending_request_read", "subject_pending_request_read"],
  ["t3_pending_request_respond", "subject_pending_request_respond"],
  ["t3_thread_configuration", "subject_thread_configuration"],
  ["t3_thread_configure", "subject_thread_configure"],
  ["t3_thread_transfer", "subject_thread_transfer"],
  ["t3_thread_fork", "subject_thread_fork"],
  ["t3_thread_merge_back", "subject_thread_merge_back"],
  ["t3_thread_search", "subject_thread_search"],
  ["t3_thread_transfers", "subject_thread_transfers"],
  ["t3_thread_organize", "subject_thread_organize"],
  ["t3_thread_update", "subject_thread_update"],
  ["t3_worktree_list", "subject_worktree_list"],
]);

function resolveCanonicalToolName(name: string): string {
  return LEGACY_TO_CANONICAL_TOOL_NAMES.get(name) ?? name;
}

function normalizeSubjectMcpToolLabel(value: string): string {
  return value.replace(/\s+(?:complete|completed)\s*$/i, "").trim();
}

// Timelines resolve every work row's tool name on each update; names repeat across updates.
// ACP titles can carry whole commands, so long labels are parsed but not kept.
const toolNameCache = new Map<string, string | null>();
const TOOL_NAME_CACHE_LIMIT = 10_000;
const TOOL_NAME_CACHE_MAX_KEY_LENGTH = 256;

function resolveSubjectMcpToolName(value: string): string | null {
  if (value.length > TOOL_NAME_CACHE_MAX_KEY_LENGTH) return parseSubjectMcpToolName(value);
  const cached = toolNameCache.get(value);
  if (cached !== undefined) return cached;
  const name = parseSubjectMcpToolName(value);
  if (toolNameCache.size >= TOOL_NAME_CACHE_LIMIT) toolNameCache.clear();
  toolNameCache.set(value, name);
  return name;
}

// ACP tool prefixes vary; match loosely but require a known display-name entry.
function canonicalizeNamespaceTool(tool: string): string {
  const canonical = resolveCanonicalToolName(tool);
  return Object.hasOwn(SUBJECT_MCP_TOOLS, canonical) ? canonical : tool;
}

function parseSubjectMcpToolName(value: string): string | null {
  const label = normalizeSubjectMcpToolLabel(value);
  const mcpMatch = /^mcp__(?<server>.+?)__(?<tool>.+)$/i.exec(label);
  if (mcpMatch?.groups) {
    const { server, tool } = mcpMatch.groups;
    return server !== undefined &&
      tool !== undefined &&
      (SUBJECT_MCP_SERVER_ALIASES.has(server.toLowerCase()) ||
        /^(?:t3|subject)[-_]?code(?:[-_]direct)?$/i.test(server))
      ? canonicalizeNamespaceTool(tool)
      : null;
  }

  const namespaceMatch =
    /^(?<server>subject[-_]code[-_]direct|t3[-_]code[-_]direct|subject-code|subject_code|subjectcode|thesubject-code|t3_code|t3code)(?:[.:/]|__|\s*·\s*)(?<tool>.+)$/i.exec(
      label,
    );
  if (namespaceMatch?.groups) {
    return namespaceMatch.groups.tool === undefined
      ? null
      : canonicalizeNamespaceTool(namespaceMatch.groups.tool);
  }

  const legacySubjectNamespaceMatch =
    /^(?:mcp[-_]{1,2})?t3[-_ ]?code(?:__|[-_.:/ ])(?<tool>.+)$/i.exec(label);
  const canonicalSubjectNamespaceMatch =
    /^(?:mcp[-_]{1,2})?subject[-_ ]?code(?:__|[-_.:/ ])(?<tool>.+)$/i.exec(label);
  const prefixed = legacySubjectNamespaceMatch ?? canonicalSubjectNamespaceMatch;
  const candidate = prefixed?.groups?.tool ?? label;
  const canonical = resolveCanonicalToolName(candidate);
  const resolved = Object.hasOwn(SUBJECT_MCP_TOOLS, canonical)
    ? canonical
    : Object.hasOwn(SUBJECT_MCP_TOOLS, candidate)
      ? candidate
      : null;
  if (resolved !== null) return resolved;
  // OpenCode 2 thread prefixes can contain underscores; choose the longest known tool-name suffix.
  if (!/^(?:t3|subject)-code-/i.test(label)) return null;
  let longest: string | null = null;
  for (const tool of Object.keys(SUBJECT_MCP_TOOLS)) {
    if (label.endsWith(`_${tool}`) && tool.length > (longest?.length ?? 0)) longest = tool;
  }
  return longest;
}

export function resolveSubjectMcpToolId(toolName: string | null | undefined): string | null {
  const name = toolName == null ? null : resolveSubjectMcpToolName(toolName);
  return name !== null && Object.hasOwn(SUBJECT_MCP_TOOLS, name) ? name : null;
}

type SummaryInput = Readonly<Record<string, unknown>>;

const asSummaryInput = (input: unknown): SummaryInput | undefined =>
  typeof input === "object" && input !== null ? (input as SummaryInput) : undefined;

/** Action tools present each call as the single-purpose tool its action replaced. */
const ACTION_TOOLS: Readonly<Record<string, (action: string) => string | undefined>> = {
  preview_act: (action) => `preview_${action}`,
  t3_queue: (action) => `subject_queue_${action}`,
  subject_queue: (action) => `subject_queue_${action}`,
  t3_pending_request: (action) => `subject_pending_request_${action}`,
  subject_pending_request: (action) => `subject_pending_request_${action}`,
  subject_thread_transfer: (action) =>
    ({
      fork: "subject_thread_fork",
      merge_back: "subject_thread_merge_back",
      status: "subject_thread_transfers",
    })[action],
};

/** Pass the call's input so an action tool resolves to the labels and summary of its action. */
export function resolveSubjectMcpToolDefinition(
  toolName: string | null | undefined,
  input?: unknown,
): SubjectMcpToolDefinition | null {
  const name = toolName == null ? null : resolveSubjectMcpToolName(toolName);
  if (name === null || !Object.hasOwn(SUBJECT_MCP_TOOLS, name)) return null;
  const action = asSummaryInput(input)?.action;
  const actionTool = typeof action === "string" ? ACTION_TOOLS[name]?.(action) : undefined;
  return actionTool !== undefined && Object.hasOwn(SUBJECT_MCP_TOOLS, actionTool)
    ? SUBJECT_MCP_TOOLS[actionTool]!
    : SUBJECT_MCP_TOOLS[name]!;
}

/** Tools whose summary depends on which fields a call sets. */
const ACTION_SUMMARIES: Readonly<
  Record<string, (input: SummaryInput) => SubjectMcpToolSummaryAction | undefined>
> = {
  subject_thread_configure: ({ modelSelection }) =>
    modelSelection === undefined ? "thread-configuration" : "thread-configure",
  schedule_task: ({ scheduledTaskId }) =>
    scheduledTaskId === undefined ? "schedule-create" : "schedule-update",
};

export function resolveSubjectMcpSummaryAction(
  toolName: string | null | undefined,
  input: unknown,
): SubjectMcpToolSummaryAction | null {
  const definition = resolveSubjectMcpToolDefinition(toolName, input);
  if (definition === null) return null;
  const summarize = ACTION_SUMMARIES[resolveSubjectMcpToolName(toolName!) ?? ""];
  const fields = asSummaryInput(input);
  return (fields && summarize?.(fields)) ?? definition.summaryAction;
}

export function resolveSubjectMcpToolPresentation(
  toolName: string | null | undefined,
  input?: unknown,
): SubjectMcpToolPresentation | null {
  const definition = resolveSubjectMcpToolDefinition(toolName, input);
  return definition === null ? null : { displayName: definition.displayName, logo: "subject-code" };
}
