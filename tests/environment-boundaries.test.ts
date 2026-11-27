import { build } from "esbuild";
import { describe, expect, it } from "vitest";

const browserEntries = [
  "packages/contracts/src/index.ts",
  "packages/core/src/index.ts",
  "packages/figures/src/index.ts",
  "packages/runtime/src/index.ts",
  "packages/renderer-web/src/index.ts",
  "packages/components/src/index.ts",
  "packages/components/src/visual-kit.ts",
  "packages/domains/src/index.ts",
];

describe("浏览器入口", () => {
  it("主入口可打包为 browser", async () => {
    for (const entry of browserEntries) {
      await expect(
        build({
          entryPoints: [entry],
          bundle: true,
          platform: "browser",
          format: "esm",
          write: false,
          logLevel: "silent",
        }),
        entry
      ).resolves.toBeDefined();
    }
  }, 30000);
});
