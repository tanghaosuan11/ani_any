import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, describe, expect, it } from "vitest";
import { freezeBaseline, readMustExplain } from "../../scripts/lib/director-baseline";

const bases: string[] = [];

function sourceRun(): string {
  const base = mkdtempSync(join(tmpdir(), "aniany-baseline-"));
  bases.push(base);
  mkdirSync(join(base, "ai-runs", "run-test", "runs"), { recursive: true });
  mkdirSync(join(base, "ai-runs", "run-test", "artifacts"), { recursive: true });
  writeFileSync(join(base, "ai-runs", "run-test", "meta.json"), JSON.stringify({ question: "测试题" }), "utf-8");
  writeFileSync(join(base, "ai-runs", "run-test", "runs", "run-test.json"), JSON.stringify({ outputs: {} }), "utf-8");
  return base;
}

afterAll(() => {
  for (const base of bases) rmSync(base, { recursive: true, force: true });
});

describe("baseline 冻结", () => {
  it("复制 run 并写 manifest", () => {
    const base = sourceRun();
    const out = join(base, "baseline");
    const result = freezeBaseline({
      sourceDir: join(base, "ai-runs"),
      outDir: out,
      rows: [{ runId: "run-test", question: "测试题", versions: { knowledge: "13" } }],
      mustExplain: { "run-test": ["c1"] },
    });
    expect(result.runs[0]).toMatchObject({ runId: "run-test", mustExplain: ["c1"] });
    expect(existsSync(join(out, "run-test", "meta.json"))).toBe(true);
    expect(JSON.parse(readFileSync(join(out, "manifest.json"), "utf-8"))).toMatchObject({
      schemaVersion: "director-baseline/2",
      runs: [{ runId: "run-test", mustExplain: ["c1"] }],
    });
  });

  it("dry-run 不写盘", () => {
    const base = sourceRun();
    const out = join(base, "baseline");
    const result = freezeBaseline({
      sourceDir: join(base, "ai-runs"),
      outDir: out,
      rows: [{ runId: "run-test" }],
      dryRun: true,
    });
    expect(result.runs).toHaveLength(1);
    expect(existsSync(out)).toBe(false);
  });

  it("缺清单的 run 拒绝冻结", () => {
    const base = sourceRun();
    expect(() =>
      freezeBaseline({ sourceDir: join(base, "ai-runs"), outDir: join(base, "baseline"), rows: [{ runId: "missing" }] })
    ).toThrow("缺少清单");
  });

  it("严格模式要求 must-explain", () => {
    const base = sourceRun();
    expect(() =>
      freezeBaseline({
        sourceDir: join(base, "ai-runs"),
        outDir: join(base, "baseline"),
        rows: [{ runId: "run-test" }],
        requireMustExplain: true,
      })
    ).toThrow("must-explain 未评审");
  });

  it("已评审的空数组可通过严格模式", () => {
    const base = sourceRun();
    const result = freezeBaseline({
      sourceDir: join(base, "ai-runs"),
      outDir: join(base, "baseline"),
      rows: [{ runId: "run-test" }],
      mustExplain: { "run-test": [] },
      requireMustExplain: true,
    });
    expect(result.runs[0]?.mustExplain).toEqual([]);
  });

  it("拒绝把输出写进源 run", () => {
    const base = sourceRun();
    expect(() =>
      freezeBaseline({
        sourceDir: join(base, "ai-runs"),
        outDir: join(base, "ai-runs", "run-test", "baseline"),
        rows: [{ runId: "run-test" }],
      })
    ).toThrow("不能在源 run 内部");
  });

  it("must-explain 文件必须是 string[]", () => {
    const base = sourceRun();
    const path = join(base, "must-explain.json");
    writeFileSync(path, JSON.stringify({ "run-test": ["c1"], bad: "c1" }), "utf-8");
    expect(() => readMustExplain(path)).toThrow("必须是 string[]");
  });
});
