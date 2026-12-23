import js from "@eslint/js";
import globals from "globals";

// Só regras de correção: o estilo do código (aspas duplas, etc.) não é imposto aqui.
export default [
  {
    ignores: ["node_modules/**", "src/vendor/**", "coverage/**", "reports/**", ".stryker-tmp/**", "plan/**", ".claude/**", ".github/modernize/**"]
  },
  {
    files: ["**/*.js", "**/*.mjs"],
    languageOptions: {
      ecmaVersion: "latest",
      sourceType: "module",
      globals: { ...globals.browser, chrome: "readonly" }
    },
    linterOptions: { reportUnusedDisableDirectives: "error" },
    rules: {
      ...js.configs.recommended.rules,
      "no-unused-vars": ["error", { argsIgnorePattern: "^_", varsIgnorePattern: "^_", caughtErrorsIgnorePattern: "^_" }],
      "prefer-const": "error",
      "no-var": "error",
      eqeqeq: ["error", "always", { null: "ignore" }]
    }
  },
  {
    files: ["src/scripts/content.js", "src/scripts/endpoint-recorder.js", "src/scripts/endpoint-collector.js"],
    languageOptions: { sourceType: "script" }
  },
  {
    files: ["tests/**/*.js"],
    languageOptions: { globals: { ...globals.browser, ...globals.node, ...globals.vitest, chrome: "writable" } }
  },
  {
    files: ["scripts/**/*.mjs", "*.config.js"],
    languageOptions: { globals: { ...globals.node } }
  }
];
