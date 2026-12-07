import { expect } from "e2e";

import { test, WEB } from "./t3.ts";

test(
  "A seeded thread opens by its link and shows its history",
  WEB,
  async ({ thesubject, app, screen }) => {
    const project = await thesubject.project("demo");
    const thread = await thesubject.thread({
      project,
      title: "Earlier work",
      messages: ["first", "second"],
    });
    await thesubject.open(thread);

    await expect(screen.getByText("second fixture turn complete", { exact: false })).toBeVisible();
    await app.screenshot("thread");
  },
);
