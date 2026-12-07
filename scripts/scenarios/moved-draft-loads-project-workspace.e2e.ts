import { expect } from "e2e";

import { test, WEB } from "./t3.ts";

test(
  "A moved draft loads the workspace default of a project it has never opened",
  WEB,
  async ({ thesubject, app, browser, screen }) => {
    await thesubject.project("checkout-project", {
      "subject.json": JSON.stringify({ defaultThreadEnvMode: "local" }),
    });
    await thesubject.open();
    const picker = browser.locator("[data-draft-project-trigger]");
    const workspace = browser.locator('[data-composer-shortcut="composer.workspace"]');
    await picker.filter({ hasText: "checkout-project" }).waitFor();
    await screen.getByRole("textbox").fill("Plan the implementation");

    await thesubject.project("worktree-project", {
      "subject.json": JSON.stringify({ defaultThreadEnvMode: "worktree" }),
    });
    await picker.tap();
    await screen.getByRole("option", "worktree-project", { exact: true }).tap();
    await picker.filter({ hasText: "worktree-project" }).waitFor();
    await app.screenshot("workspace-after-moving-draft");
    await expect(workspace).toContainText("New worktree");
  },
);
