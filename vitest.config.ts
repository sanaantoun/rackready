import { defineConfig } from "vitest/config";

// Unit tests cover the pure domain logic only, so skip the app's Vite plugins.
export default defineConfig({
  test: { include: ["test/**/*.test.ts"], environment: "node" }
});
