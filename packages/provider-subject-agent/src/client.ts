import { ProviderDriverKind } from "@thesubject/contracts";
import { defineProviderClient } from "@thesubject/provider-core/client";

import { SubjectAgentSettings } from "./settings.ts";

export const subjectAgentClient = defineProviderClient({
  driverKind: ProviderDriverKind.make("subjectAgent"),
  label: "The Subject Agent",
  featured: true,
  hasDefaultInstance: true,
  settingsSchema: SubjectAgentSettings,
  icon: {
    viewBox: "0 0 24 24",
    fill: { light: "#0F0F0F", dark: "#F5F5F5" },
    paths: [
      {
        d: "M4 5.5A1.5 1.5 0 0 1 5.5 4h13A1.5 1.5 0 0 1 20 5.5v13a1.5 1.5 0 0 1-1.5 1.5h-13A1.5 1.5 0 0 1 4 18.5v-13Zm3 2.75v1.5h10v-1.5H7Zm0 4v1.5h6.5v-1.5H7Zm0 4v1.5h8.25v-1.5H7Z",
        fillRule: "evenodd",
      },
    ],
  },
});
