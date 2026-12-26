import js from "@eslint/js";
import globals from "globals";

export default [{
  files: ["**/*.{js,mjs}"],
  languageOptions: { globals: globals.nodeBuiltin },
  rules: {
    ...js.configs.recommended.rules,
    "no-unused-vars": ["error", { argsIgnorePattern: "^_", caughtErrors: "none" }],
  },
}];
