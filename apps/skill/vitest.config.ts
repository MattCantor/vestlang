import { defineConfig } from "vitest/config";

// Most tests start a Node process or several, which can be slow on a busy machine.
export default defineConfig({
  test: { testTimeout: 60_000 },
});
