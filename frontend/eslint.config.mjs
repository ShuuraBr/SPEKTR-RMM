import { defineConfig, globalIgnores } from "eslint/config";
import nextVitals from "eslint-config-next/core-web-vitals";
import nextTs from "eslint-config-next/typescript";

const eslintConfig = defineConfig([
  ...nextVitals,
  ...nextTs,
  // Override default ignores of eslint-config-next.
  globalIgnores([
    // Default ignores of eslint-config-next:
    ".next/**",
    "out/**",
    "build/**",
    "next-env.d.ts",
  ]),
  {
    rules: {
      // Align with backend/eslint.config.mjs — keep visible as warnings while
      // enforcing real runtime/hook/JSX correctness rules as blocking errors.
      "@typescript-eslint/no-explicit-any": "warn",
      // React Compiler strict rules (compiler is not enabled in next.config):
      // surface as warnings instead of blocking CI on hydration-safe effects
      // and upstream MapLibre/canvas ref adapters.
      "react-hooks/set-state-in-effect": "warn",
      "react-hooks/refs": "warn",
      "react-hooks/preserve-manual-memoization": "warn",
    },
  },
]);

export default eslintConfig;
