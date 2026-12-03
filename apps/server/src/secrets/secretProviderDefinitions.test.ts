import { expect, it } from "@effect/vitest";

import {
  BUILT_IN_SECRET_PROVIDER_DRIVER_LIST,
  secretProviderDefinitions,
} from "./secretProviderDefinitions.ts";

it("runs a driver for every secret provider the server and clients read, in their order", () => {
  const drivers: ReadonlyArray<{ readonly definition: unknown }> =
    BUILT_IN_SECRET_PROVIDER_DRIVER_LIST;
  expect(drivers.map((driver) => driver.definition)).toEqual(secretProviderDefinitions.definitions);
});
