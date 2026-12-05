import { describe, expect, it } from "vite-plus/test";

import { resolveMinNodeVersion } from "./node-version.ts";

describe("resolveMinNodeVersion", () => {
  it("reads a single exact version", () => {
    expect(resolveMinNodeVersion("22.16.0")).toBe("22.16.0");
  });

  it("reads a caret range", () => {
    expect(resolveMinNodeVersion("^22.16.0")).toBe("22.16.0");
  });

  it("reads a tilde range", () => {
    expect(resolveMinNodeVersion("~22.16.3")).toBe("22.16.3");
  });

  it("reads a greater-than-or-equal range", () => {
    expect(resolveMinNodeVersion(">=24.10.0")).toBe("24.10.0");
  });

  it("reads the minimum of a compound range", () => {
    expect(resolveMinNodeVersion("^22.16 || ^23.11 || >=24.10")).toBe("22.16.0");
  });

  it("keeps the lowest major of a compound range", () => {
    expect(resolveMinNodeVersion(">=24.10 || ^22.16.0")).toBe("22.16.0");
  });

  it("rejects a range with no concrete version", () => {
    expect(() => resolveMinNodeVersion(">=22")).not.toThrow(); // parses to 22.0.0
    expect(() => resolveMinNodeVersion("||")).toThrow(); // empty alternatives
    expect(() => resolveMinNodeVersion("")).toThrow();
  });
});
