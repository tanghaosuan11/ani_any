import { existsSync, mkdtempSync, readdirSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { freezeRun } from "../../scripts/lib/debug/freeze";

const FIXTURES = join(process.cwd(), "tests", "fixtures", "runs");

describe("冻结运行", () => {
  it("把模型产物复制到指定 fixture 目录", () => {
    const runId = readdirSync(FIXTURES, { withFileTypes: true }).find((entry) => entry.isDirectory())?.name;
    expect(runId).toBeTruthy();
    const targetRoot = mkdtempSync(join(tmpdir(), "aniany-freeze-"));
    try {
      const result = freezeRun(runId!, { baseDir: FIXTURES, fixturesDir: targetRoot });
      expect(result.runId).toBe(runId);
      expect(existsSync(join(result.target, "runs", `${runId}.json`))).toBe(true);
      expect(existsSync(join(result.target, "meta.json"))).toBe(true);
      expect(result.copied.length).toBeGreaterThan(0);
    } finally {
      rmSync(targetRoot, { recursive: true, force: true });
    }
  });
});
