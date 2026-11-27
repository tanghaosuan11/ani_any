import { describe, expect, it } from "vitest";
import { formatFrameStats, parseFrameStats, parseJankSummary } from "../scripts/lib/frame-stats";

const COLUMNS = ["Flags", "IntendedVsync", "Vsync", "OldestInputEvent", "NewestInputEvent", "HandleInputStart", "FrameCompleted"];

/** 一帧：耗时 ms，flags=1 表示完成。 */
function row(ms: number, flags = 1, intended = 1_000_000_000): string {
  const completed = intended + Math.round(ms * 1e6);
  return [flags, intended, intended, 0, 0, intended, completed].join(",");
}

function sample(rows: string[]): string {
  return [
    "Applications Graphics Acceleration Info:",
    "Janky frames: 3 (6.00%)",
    "---PROFILEDATA---",
    COLUMNS.join(","),
    ...rows,
    "---PROFILEDATA---",
  ].join("\n");
}

describe("framestats 解析", () => {
  it("只统计完成的帧，并按 vsync 预算判超时", () => {
    const stats = parseFrameStats(sample([row(4), row(6), row(9), row(20), row(5, 0)]), 120);
    expect(stats).not.toBeNull();
    expect(stats!.frames).toBe(4);
    expect(stats!.janky).toBe(2);
    expect(stats!.budget).toBeCloseTo(8.333, 2);
    expect(stats!.max).toBeCloseTo(20, 1);
  });

  it("分位数取排序后的位置", () => {
    const stats = parseFrameStats(sample([row(1), row(2), row(3), row(4), row(5)]), 120);
    expect(stats!.p50).toBeCloseTo(3, 1);
    expect(stats!.p90).toBeCloseTo(5, 1);
    expect(stats!.p95).toBeCloseTo(5, 1);
  });

  it("列序变化不影响（按表头取）", () => {
    const reordered = [
      "Janky frames: 0 (0.00%)",
      "---PROFILEDATA---",
      ["FrameCompleted", "Unused", "IntendedVsync", "Flags"].join(","),
      [2_000_000_000, 0, 2_000_000_000, 1].join(","),
      "---PROFILEDATA---",
    ].join("\n");
    const stats = parseFrameStats(reordered, 120);
    expect(stats!.frames).toBe(1);
    expect(stats!.p50).toBeCloseTo(0, 1);
  });

  it("没有帧时间轴时返回 null", () => {
    expect(parseFrameStats("Janky frames: 5 (10.00%)", 120)).toBeNull();
  });

  it("解析系统摘要，并输出一行结论", () => {
    expect(parseJankSummary("Janky frames: 12 (3.45%)")).toEqual({ janky: 12, ratio: 0.0345 });
    const stats = parseFrameStats(sample([row(4), row(12)]), 120)!;
    expect(formatFrameStats(stats)).toMatch(/2 帧.*超预算 1（50\.0%）/);
  });
});
