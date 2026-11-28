import { defineConfig, globalIgnores } from "eslint/config";
import nextVitals from "eslint-config-next/core-web-vitals";
import nextTs from "eslint-config-next/typescript";

const eslintConfig = defineConfig([
  ...nextVitals,
  ...nextTs,
  {
    files: ["desktop/**/*.cjs"],
    rules: {
      // Electron's sandboxed preload and main-process entry points use CommonJS.
      "@typescript-eslint/no-require-imports": "off",
    },
  },
  // Override default ignores of eslint-config-next.
  globalIgnores([
    // Default ignores of eslint-config-next:
    ".next/**",
    "out/**",
    "build/**",
    "next-env.d.ts",
    "desktop/.staging/**",
    "desktop/web/**",
    "desktop/dist/**",
    // Capacitor iOS: copies of the static export (docs/integrations/IOS.md).
    "ios-web/**",
    "ios/App/App/public/**",
  ]),
]);

export default eslintConfig;
