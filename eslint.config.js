import js from "@eslint/js";
import globals from "globals";

export default [
  { ignores: ["dist-client/**", "node_modules/**"] },
  {
    files: ["**/*.js"],
    languageOptions: {
      ecmaVersion: "latest",
      sourceType: "module",
      globals: { ...globals.browser, ...globals.node }
    },
    rules: js.configs.recommended.rules
  }
];
