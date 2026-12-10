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
    // Cloudflare build output (OpenNext + wrangler):
    ".open-next/**",
    ".wrangler/**",
    // Stand-alone redirect Worker, deployed by hand (not part of the app).
    "workers/**",
  ]),
  // Times are Slovak wherever the code runs (lib/zoned.ts): the machine's own zone gave wrong days and
  // hours before (October 2026). Tests may build dates however they like (outside review A37).
  {
    files: ["app/**/*.{ts,tsx}", "components/**/*.{ts,tsx}", "lib/**/*.{ts,tsx}", "worker.ts"],
    ignores: ["**/*.test.ts", "lib/zoned.ts"],
    rules: {
      "no-restricted-syntax": [
        "error",
        {
          selector: "CallExpression[callee.property.name=/^(getHours|getMinutes|getDate|getDay|getMonth|getFullYear|setHours|setMinutes|setDate|setMonth|setFullYear)$/]",
          message: "Local-time Date getters and setters follow the machine's zone: use lib/zoned.ts (wallClock, zonedDate, clock).",
        },
      ],
    },
  },
  // Stand-alone CommonJS helper scripts (run by hand with node): require() is how they load modules.
  {
    files: ["**/*.cjs"],
    rules: { "@typescript-eslint/no-require-imports": "off" },
  },
]);

export default eslintConfig;
