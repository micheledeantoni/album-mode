const js = require("@eslint/js");
const globals = require("globals");
module.exports = [
  {
    ignores: [
      "00-runtime/**",
      "installer/node_modules/**",
      "installer/**/target/**",
      "installer/src-tauri/resources/**",
      "installer/src-tauri/gen/**",
      "src/**",
    ],
  },
  js.configs.recommended,
  {
    files: ["**/*.cjs"],
    languageOptions: { sourceType: "commonjs", globals: globals.node },
  },
  {
    files: ["tests/listening-view.test.cjs"],
    languageOptions: { globals: { document: "readonly" } },
  },
  {
    files: ["index.js", "album-mode-launcher.js", "installer/ui/app.js"],
    languageOptions: {
      sourceType: "script",
      globals: { ...globals.browser, Spicetify: "readonly" },
    },
  },
  {
    rules: {
      "no-constant-condition": ["error", { checkLoops: false }],
      "no-unused-vars": [
        "error",
        {
          argsIgnorePattern: "^_",
          caughtErrors: "none",
          varsIgnorePattern: "^render$",
        },
      ],
    },
  },
];
