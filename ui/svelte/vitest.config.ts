import { createRequire } from "node:module";
import { svelte } from "@sveltejs/vite-plugin-svelte";
import { defineConfig } from "vitest/config";

const require = createRequire(import.meta.url);

export default defineConfig({
  plugins: [svelte({ compilerOptions: { runes: true, hmr: false } })],
  resolve: {
    conditions: ["browser"],
    alias: {
      "zod/mini": require.resolve("zod/mini"),
      "zod/v4/core": require.resolve("zod/v4/core"),
      zod: require.resolve("zod"),
    },
  },
  test: {
    environment: "jsdom",
    include: ["tests/**/*.test.ts"],
    restoreMocks: true,
  },
});
