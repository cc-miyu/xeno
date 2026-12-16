import sonarjs from "eslint-plugin-sonarjs";
import globals from "globals";

export default [{
  files: ["**/*.js"],
  languageOptions: {
    ecmaVersion: 2025, sourceType: "module",
    globals: { ...globals.browser, ...globals.webextensions, ...globals.node, __RELAY_PORT__: "readonly" },
  },
  plugins: { sonarjs },
  rules: {
    "sonarjs/cognitive-complexity": ["error", 15],
    "sonarjs/no-identical-functions": "error",
    "sonarjs/no-duplicate-string": ["error", { threshold: 6 }],
    "sonarjs/no-collapsible-if": "error",
    "sonarjs/no-inverted-boolean-check": "error",
    "sonarjs/no-redundant-boolean": "error",
    "sonarjs/no-unused-collection": "error",
    "sonarjs/no-element-overwrite": "error",
    "sonarjs/no-collection-size-mischeck": "error",
    "sonarjs/no-all-duplicated-branches": "error",
    "sonarjs/no-identical-conditions": "error",
    "sonarjs/no-gratuitous-expressions": "error",
    "sonarjs/no-ignored-return": "error",
    "sonarjs/non-existent-operator": "error",
    "sonarjs/no-use-of-empty-return-value": "error",
    "sonarjs/no-nested-assignment": "error",
    "sonarjs/no-same-line-conditional": "error",
    "sonarjs/too-many-break-or-continue-in-loop": "error",
    "sonarjs/no-extra-arguments": "error",
    "sonarjs/no-primitive-wrappers": "error",
  },
}];
