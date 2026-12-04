import { defineConfig } from "vitest/config";
import path from "node:path";

// The lifecycle regression tests (the owner's order, 10-20): one throwaway local Postgres for the run, one file at a time.
// Run by `pnpm test` and scripts/lifecycle-tests.sh. Files run one at a time (fileParallelism: false).
const root = path.resolve(__dirname, "../..");
export default defineConfig({
  root,
  resolve: { alias: { "@shared": path.resolve(root, "shared"), "@": path.resolve(root, "client/src") } },
  test: {
    include: ["tests/lifecycle/**/*.test.ts"],
    globalSetup: ["tests/lifecycle/globalSetup.ts"],
    setupFiles: ["tests/lifecycle/setup.ts"],
    fileParallelism: false,
    // One worker: the owner's rule for a shared laptop.
    maxWorkers: 1,
    minWorkers: 1,
    pool: "forks",
    testTimeout: 180_000,
    hookTimeout: 300_000,
    environment: "node",
    reporters: ["verbose"],
  },
});
