import { expect } from "e2e";

import { test, WEB } from "./t3.ts";

test(
  "An invalid host filter keeps the Issues page open",
  WEB,
  async ({ thesubject, app, browser }) => {
    await thesubject.project("demo");
    await thesubject.open("/issues?host=true");

    await app.screenshot("issues-invalid-host");
    await expect(browser.locator("h1")).toHaveText("Issues");
  },
);
