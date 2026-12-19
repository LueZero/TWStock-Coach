import path from "node:path";

import { defineConfig } from "vitest/config";

export default defineConfig({
  resolve: {
    alias: {
      "@": path.resolve(import.meta.dirname, "./app"),
      "@shared": path.resolve(import.meta.dirname, "./shared"),
    },
  },
  test: {
    // Inline only the engine under test so the OAuth fixture runs before imports.
    server: { deps: { inline: [/chatgpt-subscription-engine\.js$/] } },
    env: { DATABASE_URL: "pglite:memory" },
    include: ["tests/**/*.test.ts"],
    exclude: [
      "**/node_modules/**",
      "**/.git/**",
      "**/dist/**",
      "**/.react-router/**",
    ],
  },
});
