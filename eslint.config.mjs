import { defineConfig, globalIgnores } from "eslint/config"
import nextVitals from "eslint-config-next/core-web-vitals"
import nextTypeScript from "eslint-config-next/typescript"
import prettier from "eslint-config-prettier/flat"
import jsxA11y from "eslint-plugin-jsx-a11y"

/** Configuration is read through typed accessors; only framework-provided variables may be read directly. */
const envRestriction = {
  selector:
    "MemberExpression[object.type='MemberExpression'][object.object.name='process'][object.property.name='env'][property.name!=/^(NODE_ENV|NEXT_RUNTIME|NEXT_PHASE|VERCEL|VERCEL_ENV|VERCEL_URL|CI)$/]",
  message: "Read configuration through `env` (lib/env.ts) or `publicEnv` (lib/public-env.ts).",
}

export default defineConfig([
  ...nextVitals,
  ...nextTypeScript,
  {
    name: "anon.li/rules",
    rules: {
      "@typescript-eslint/no-explicit-any": "error",
      "@typescript-eslint/no-unused-vars": ["error", { argsIgnorePattern: "^_", varsIgnorePattern: "^_" }],
      // Type-only imports are erased; with verbatimModuleSyntax they must be marked.
      "@typescript-eslint/consistent-type-imports": [
        "error",
        // `typeof import("…")` stays allowed for vi.importActual and friends.
        { prefer: "type-imports", fixStyle: "inline-type-imports", disallowTypeAnnotations: false },
      ],
      "@typescript-eslint/no-import-type-side-effects": "error",
      "import/no-duplicates": ["error", { "prefer-inline": true }],
      "import/order": [
        "error",
        {
          groups: ["builtin", "external", "internal", ["parent", "sibling", "index"]],
          pathGroups: [{ pattern: "@/**", group: "internal" }],
          pathGroupsExcludedImportTypes: ["builtin"],
          "newlines-between": "always",
          alphabetize: { order: "asc", caseInsensitive: true },
        },
      ],
      // Server code logs through lib/logger.ts (sanitized, structured).
      "no-console": "error",
      ...jsxA11y.flatConfigs.recommended.rules,
      // autoFocus is used only where moving focus is the expected behavior: a
      // dialog's first field, an inline editor the user just opened, or a code
      // entry step (WAI-ARIA dialog pattern).
      "jsx-a11y/no-autofocus": "off",
      // Radix-based form controls render native, labelable elements.
      "jsx-a11y/label-has-associated-control": [
        "error",
        {
          controlComponents: ["Checkbox", "Input", "RadioGroupItem", "Switch", "Textarea"],
          assert: "either",
          depth: 3,
        },
      ],
    },
  },
  {
    name: "anon.li/type-aware",
    files: ["**/*.{ts,tsx,mts}"],
    languageOptions: {
      parserOptions: { projectService: true, tsconfigRootDir: import.meta.dirname },
    },
    rules: {
      "@typescript-eslint/await-thenable": "error",
      "@typescript-eslint/no-floating-promises": "error",
      // JSX handlers may be async; React ignores their return value.
      "@typescript-eslint/no-misused-promises": ["error", { checksVoidReturn: { attributes: false } }],
      "@typescript-eslint/switch-exhaustiveness-check": ["error", { considerDefaultExhaustiveForUnions: true }],
    },
  },
  {
    // Configuration is read through typed accessors; only framework-provided
    // variables may be read directly.
    name: "anon.li/env",
    files: ["**/*.{ts,tsx}"],
    ignores: [
      "lib/env.ts",
      "lib/public-env.ts",
      "lib/logger.ts",
      "next.config.ts",
      "instrumentation.ts",
      "instrumentation-client.ts",
      "prisma.config.ts",
      "vitest.config.ts",
      "tests/**",
    ],
    rules: {
      "no-restricted-syntax": ["error", envRestriction],
    },
  },
  {
    // Routes, pages and server actions reach the database through lib/data
    // (reads) and lib/services (writes), never through Prisma directly.
    name: "anon.li/layers/server",
    files: ["app/**/*.{ts,tsx}", "actions/**/*.ts"],
    // The readiness probe pings the database itself.
    ignores: ["app/api/health/ready/route.ts"],
    rules: {
      "no-restricted-imports": [
        "error",
        {
          paths: [
            {
              name: "@/lib/prisma",
              message: "Read through lib/data and write through lib/services.",
              allowTypeImports: true,
            },
          ],
        },
      ],
    },
  },
  {
    // lib/data is the read side; every write belongs to a service that owns
    // the invariant it maintains.
    name: "anon.li/layers/data",
    files: ["lib/data/**/*.ts"],
    rules: {
      // Flat config replaces, not merges, rule options: repeat the env guard.
      "no-restricted-syntax": [
        "error",
        envRestriction,
        {
          selector:
            "CallExpression > MemberExpression.callee[property.name=/^(create|createMany|createManyAndReturn|update|updateMany|updateManyAndReturn|upsert|delete|deleteMany|\\$executeRaw|\\$executeRawUnsafe|\\$transaction)$/]",
          message: "lib/data is read-only: move this write into a service in lib/services.",
        },
      ],
    },
  },
  {
    // UI code may share service and Prisma types but never import them at runtime.
    name: "anon.li/layers/ui",
    files: ["components/**/*.{ts,tsx}", "hooks/**/*.{ts,tsx}"],
    rules: {
      "no-restricted-imports": [
        "error",
        {
          paths: [{ name: "@/lib/prisma", message: "UI code never touches the database.", allowTypeImports: true }],
          patterns: [
            {
              group: ["@/lib/services/*", "@/lib/services/**"],
              message: "Call a server action or API route; UI code may import service types only.",
              allowTypeImports: true,
            },
          ],
        },
      ],
    },
  },
  {
    // Loosely typed mocks (`mockImplementation(async …)` on a cast vi.fn())
    // trip checksVoidReturn without a real misuse.
    name: "anon.li/tests",
    files: ["tests/**", "**/*.test.{ts,tsx}"],
    rules: { "@typescript-eslint/no-misused-promises": "off" },
  },
  {
    // The logger itself, and the guard that tells people bare `bun test` is
    // blocked, are the only console writers.
    name: "anon.li/console",
    files: ["lib/logger.ts", "tests/support/bun-test-guard.ts"],
    rules: { "no-console": "off" },
  },
  // Formatting is Prettier's job; turn off any stylistic rule it would fight.
  prettier,
  globalIgnores([
    "next-env.d.ts",
    // Local tooling state (agent worktrees, settings); never source.
    ".claude/**",
    // Gitignored local ops scripts; absent in CI, so linting them locally
    // would make `bun run lint` disagree with CI.
    "scripts/**",
  ]),
])
