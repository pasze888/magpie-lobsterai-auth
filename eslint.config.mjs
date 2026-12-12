import js from "@eslint/js";
import globals from "globals";

export default [
  { ignores: ["node_modules/**", "*.tgz"] },
  js.configs.recommended,
  {
    files: ["**/*.mjs"],
    languageOptions: {
      ecmaVersion: "latest",
      sourceType: "module",
      globals: { ...globals.node, ...globals.browser },
    },
    rules: {
      "no-use-before-define": [
        "error",
        { functions: false, classes: true, variables: true, allowNamedExports: false },
      ],
      "no-unused-vars": [
        "error",
        { args: "none", caughtErrors: "none", varsIgnorePattern: "^_" },
      ],
      eqeqeq: ["error", "smart"],
    },
  },
];
