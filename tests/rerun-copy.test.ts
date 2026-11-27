import { existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { copyRerunInputs } from "../scripts/lib/rerun-copy";

describe("rerun 输入复制", () => {
  it("复制产物与阶段历史并改写 runId", () => {
    const base = mkdtempSync(join(tmpdir(), "aniany-rerun-copy-"));
    const source = join(base, "source");
    const target = join(base, "target");
    mkdirSync(join(source, "artifacts"), { recursive: true });
    mkdirSync(join(source, "runs"), { recursive: true });
    mkdirSync(join(source, "stage-runs"), { recursive: true });
    writeFileSync(join(source, "artifacts", "a.json"), "{}", "utf-8");
    writeFileSync(join(source, "runs", "source.json"), "{}", "utf-8");
    writeFileSync(join(source, "stage-runs", "s1.json"), JSON.stringify({ runId: "source", stageId: "knowledge" }), "utf-8");

    copyRerunInputs(source, target, "target");

    expect(existsSync(join(target, "artifacts", "a.json"))).toBe(true);
    expect(existsSync(join(target, "runs", "source.json"))).toBe(true);
    const copied = JSON.parse(readFileSync(join(target, "stage-runs", "target", "s1.json"), "utf-8")) as { runId: string };
    expect(copied.runId).toBe("target");
    expect((JSON.parse(readFileSync(join(source, "stage-runs", "s1.json"), "utf-8")) as { runId: string }).runId).toBe("source");
  });
});
