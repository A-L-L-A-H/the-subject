import "vite-plus/test/config";
import { defineConfig, mergeConfig } from "vite-plus";
import baseConfig from "../../vite.config.ts";

const { projects: _rootTestProjects, ...baseTestConfig } =
  baseConfig.test ?? {};
const { run: _rootRunConfig, ...basePackageConfig } = baseConfig;

export default mergeConfig(
  { ...basePackageConfig, test: baseTestConfig },
  defineConfig({
    test: {
      pool: "threads",
    },
  }),
);
