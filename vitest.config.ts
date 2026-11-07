import path from "path"

import { defineConfig } from "vitest/config"

export default defineConfig({
  test: {
    // Server code is the majority of the suite; a jsdom environment costs
    // ~0.5s per file to create, so only component tests get one (see projects).
    environment: "node",
    setupFiles: ["./tests/setup.ts"],
    // Reset per-test state automatically: mock call history, vi.spyOn spies,
    // and env vars stubbed with vi.stubEnv.
    clearMocks: true,
    restoreMocks: true,
    unstubEnvs: true,
    // The suite includes real Argon2id/WebCrypto integration work. Under the
    // full parallel CI load, otherwise-healthy tests can exceed Vitest's 5s
    // default even though focused runs complete normally.
    testTimeout: 15_000,
    exclude: ["**/node_modules/**", "**/dist/**", "**/.next/**", ".claude/**"],
    // `bun run test:coverage` — reports only; no thresholds are enforced yet.
    coverage: {
      provider: "v8",
      include: ["actions/**", "app/**/*.{ts,tsx}", "components/**", "config/**", "hooks/**", "lib/**", "proxy.ts"],
      exclude: ["**/*.test.{ts,tsx}", "**/*.d.ts"],
      reporter: ["text-summary", "html", "lcov"],
    },
    alias: {
      "@": path.resolve(import.meta.dirname, "./"),
    },
    // `*.test.ts` runs in node, `*.test.tsx` in jsdom. A `.ts` test that needs
    // browser globals (window, localStorage, DOM-flavoured WebCrypto) opts in
    // with a `// @vitest-environment jsdom` docblock, which overrides both.
    projects: [
      {
        extends: true,
        test: {
          name: "node",
          environment: "node",
          include: ["**/*.test.ts"],
        },
      },
      {
        extends: true,
        test: {
          name: "jsdom",
          environment: "jsdom",
          include: ["**/*.test.tsx"],
        },
      },
    ],
  },
})
