import { fileURLToPath } from "node:url";
import { defineConfig } from "vitest/config";

export default defineConfig({
  resolve: {
    alias: { "@": fileURLToPath(new URL(".", import.meta.url)) },
  },
  test: {
    environment: "node",
    include: ["lib/**/*.test.ts"],
    // Local wall-clock times in tests are Slovak, like the users'.
    // CI runs the suite a second time with TEST_TZ=America/New_York: no code may lean on the machine's own zone (outside review A37).
    env: { TZ: process.env.TEST_TZ ?? "Europe/Bratislava" },
  },
});
