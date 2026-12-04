# The Subject Agent

**The Subject Agent** is The Subject's built-in coding agent. It runs directly inside the host server on top of the [LLM Router](./llm-router.md), so you can use any API key, local runtime (Ollama, LM Studio), or OAuth provider subscription without installing a separate CLI harness.

## Set up The Subject Agent

1. Open **Settings → LLM Router** and configure at least one upstream provider (or local model server) so the router discovers at least one concrete model.
2. Open **Settings → Providers** and confirm **The Subject Agent** is enabled.
3. Start a new thread and select **The Subject Agent** as the provider.

If no upstream provider is configured yet, The Subject Agent reports that setup is required and links to **Settings → LLM Router**.

## Models and automatic escalation

By default, The Subject Agent uses three router aliases (configurable in **Settings → Providers → The Subject Agent**):

- **Default model** (`subject/coding` → `group/never-stuck`): Primary model used for tool-calling and coding turns. You can also pick any concrete model discovered by the LLM Router.
- **Escalation model** (`subject/reasoning` → `auto/reasoning`): Reasoning model used automatically when **Cascade-on-Red** triggers after a verification check fails.
- **Auxiliary model** (`subject/fast` → `auto/fast`): Fast model used for conversation compaction, rolling summaries, and background text generation (thread titles, commit messages, PR descriptions).

## Key capabilities and settings

- **Workspace-bounded editing & pre-flight checks**: Reads files with line-hash anchors (`read_file`), applies targeted edits (`edit_file`, `multi_edit`, `write_file`) with syntax/JSON/TypeScript pre-flight validation, inspects directory and symbol structure (`list_dir`, `glob_files`, `grep_search`, `repo_skeleton`), and checks Git state (`git_status`, `git_diff`, `git_log`).
- **Live shell output & verification**: `run_command` streams stdout/stderr live while truncating oversized output returned to the model context. Set **Verification command** (for example `bun x vp test run`) to automatically validate edits before a turn completes.
- **Green-Anchor Latch**: Enabled by default (`enableGreenAnchorLatch`). Tracks passing verification anchors, avoids unnecessary extra steps once checks pass after the latest edit, and escalates with a structured failure digest to the escalation model when verification fails.
- **MCP tools & scoped subagents**: Connects to the thread's authenticated Subject MCP server (`enableMcpTools`) and supports scoped child subagents (`spawn_subagent`, controlled by `enableSubagents`) plus structured planning (`submit_plan`).
- **Compaction & `/compact`**: Automatically compacts older turn history when context usage crosses **Auto-compact threshold** (default `0.85`), or run `/compact` (with optional instructions) in the composer at any time.
- **Turn steering, checkpoints & rollback**: Supports steering an active turn, clean interruption, conversation rollback to earlier turns, and O(1) thread branching/forking.

## Permission modes

- **Plan** (interaction mode): Restricts the agent to read-only inspection, `submit_plan`, and subagent queries. File writes and shell commands are blocked.
- **Supervised** (`approval-required`): Allows read-only tools and asks for approval (with diff or command previews) before file edits or `run_command`. You can allow once, allow for the session, or decline with feedback.
- **Auto-accept edits** (`auto-accept-edits`): Automatically allows file writes/edits inside the workspace while still asking before shell commands.
- **Auto** / **Full access**: Allows read, write, and shell tools within workspace bounds (clamped by any host `maxRuntimeMode` policy).

## Behaviors that are easy to miss

- **Magpie built-in router auto-detected**: If a Magpie router is listening locally, The Subject Agent's `subject/*` models work out of the box without manual provider setup. You can disable local router auto-registration with `THESUBJECT_DISABLE_LOCAL_ROUTER_AUTO_REGISTER=1`. Otherwise at least one upstream provider is required.
- **Upstream provider required without Magpie**: Because The Subject Agent routes all inference through the LLM Router, it will stay in a setup-needed state until a Magpie router is detected or at least one non-alias model is available in **Settings → LLM Router**.
- **Verification command only runs after edits**: When **Verification command** is set, it runs automatically at the end of a turn if the agent modified files during that turn and hasn't already passed verification on those edits (skipped in Plan mode).
- **Subagents inherit parent cancellation and caps**: Interrupting the parent turn immediately stops any running child subagents and cancels pending approval prompts.
- **Attachments stay outside the repo**: Image and file attachments referenced in prompts are resolved from their host attachment path rather than copied into your project checkout.
