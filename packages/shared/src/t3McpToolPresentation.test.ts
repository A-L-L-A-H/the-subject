import { describe, expect, it } from "vite-plus/test";

import {
  SUBJECT_MCP_TOOL_NAMES,
  resolveSubjectMcpSummaryAction,
  resolveSubjectMcpToolDefinition,
  resolveSubjectMcpToolPresentation,
} from "./subjectMcpToolPresentation.ts";

describe("resolveSubjectMcpToolPresentation", () => {
  it("recognizes every T3 tool across provider prefixes and completion suffixes", () => {
    for (const tool of SUBJECT_MCP_TOOL_NAMES) {
      const presentation = resolveSubjectMcpToolPresentation(tool);
      for (const prefix of [
        "mcp__subject-code__",
        "mcp__subject_code__",
        "mcp__subjectcode__",
        "T3-code.",
        "subjectcode.",
        "subject-code-direct.",
        "mcp__subject_code_direct__",
        "subject_code/",
        "subjectcode:",
        "mcp_subject-code_",
        "The Subject ",
        "subject-code · ",
      ]) {
        expect(resolveSubjectMcpToolPresentation(`${prefix}${tool} completed`), tool).toEqual(
          presentation,
        );
      }
      expect(resolveSubjectMcpToolPresentation(`mcp__another-server__${tool}`), tool).toBeNull();
    }
  });

  it("matches OpenCode 2's per-thread server names, whose thread ids hold underscores", () => {
    expect(
      resolveSubjectMcpToolPresentation("subject-code-thread_opencode2-adapter_delegate_task")
        ?.displayName,
    ).toBe("Delegate a child task");
    expect(
      resolveSubjectMcpToolPresentation("subject-code-thread_opencode2-adapter_not_a_tool"),
    ).toBeNull();
  });
});

describe("resolveSubjectMcpToolDefinition", () => {
  it("labels an action tool call as the action it ran", () => {
    expect(
      resolveSubjectMcpToolDefinition("mcp__subject-code__preview_act", { action: "type" })?.labels,
    ).toEqual(resolveSubjectMcpToolDefinition("preview_type")?.labels);
    expect(
      resolveSubjectMcpToolDefinition("subject_thread_transfer", { action: "fork" })?.displayName,
    ).toBe(resolveSubjectMcpToolDefinition("subject_thread_fork")?.displayName);
    expect(resolveSubjectMcpToolDefinition("preview_act", { action: "unknown" })?.labels[2]).toBe(
      "Used",
    );
  });
});

describe("resolveSubjectMcpSummaryAction", () => {
  it("summarizes an action tool by the action each call ran", () => {
    expect(resolveSubjectMcpSummaryAction("mcp__subject-code__t3_queue", { action: "list" })).toBe(
      "queue-list",
    );
    expect(resolveSubjectMcpSummaryAction("t3_queue", { action: "edit" })).toBe("queue-edit");
    expect(resolveSubjectMcpSummaryAction("subject_thread_transfer", { action: "status" })).toBe(
      "thread-transfers",
    );
    expect(resolveSubjectMcpSummaryAction("subject_thread_configure", {})).toBe(
      "thread-configuration",
    );
    expect(resolveSubjectMcpSummaryAction("schedule_task", { scheduledTaskId: "task-1" })).toBe(
      "schedule-update",
    );
    expect(resolveSubjectMcpSummaryAction("delegate_task", { task: "x" })).toBe("delegate");
  });
});
