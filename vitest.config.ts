import { defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    environment: "node",
    clearMocks: true,
    mockReset: true,
    restoreMocks: true,
    onConsoleLog: () => false,
    coverage: {
      thresholds: { "100": true },
      enabled: true,
      include: ["src/*.ts", "src/**/*.ts"],
      exclude: ["src/entry.ts"],
      reporter: "text",
    },
  },
});
