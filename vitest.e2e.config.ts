import { defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    include: ["tests/e2e/**/*.e2e.test.ts"],
    exclude: ["node_modules/**", "dist/**"],
    environment: "node",
    globals: false,
    testTimeout: 30000,
    hookTimeout: 30000,
  },
});
