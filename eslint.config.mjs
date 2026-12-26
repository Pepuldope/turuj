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
        // Outside review, Dec 2026: the rule above caught 1 of 8 ways a local time slips in.
        {
          selector: "NewExpression[callee.name='Date'][arguments.length>=2]",
          message: "new Date(y, m, d, …) builds the machine's local time: use zonedDate from lib/zoned.ts.",
        },
        {
          selector: "CallExpression[callee.property.name=/^(toDateString|toTimeString|getTimezoneOffset)$/]",
          message: "This follows the machine's zone: use lib/zoned.ts (wallClock, clock).",
        },
        {
          selector: "CallExpression[callee.property.name=/^(toLocaleDateString|toLocaleTimeString)$/][arguments.length<2]",
          message: "Without { timeZone: \"Europe/Bratislava\" } this shows the machine's zone: use lib/zoned.ts (clock) or pass the time zone.",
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
