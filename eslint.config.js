import js from "@eslint/js";
import globals from "globals";

export default [
  { ignores: ["dist/", "test-results/", "playwright-report/"] },
  js.configs.recommended,
  { files: ["public/js/**"], languageOptions: { globals: globals.browser } },
  { files: ["public/sw.js"], languageOptions: { globals: globals.serviceworker } },
  { files: ["scripts/**", "tests/**", "*.config.js"], languageOptions: { globals: { ...globals.node, ...globals.browser } } },
];
