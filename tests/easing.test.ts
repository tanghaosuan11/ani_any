import { describe, expect, it } from "vitest";
import { applyEasing, easeOutCubic } from "@aniany/core";

describe("统一缓动", () => {
  it("三种缓动取值一致", () => {
    expect(applyEasing(0.5, "linear")).toBe(0.5);
    expect(applyEasing(0.5, "easeOut")).toBe(0.875);
    expect(applyEasing(0.5, "easeInOut")).toBe(0.5);
    expect(applyEasing(-1, "easeOut")).toBe(0);
    expect(applyEasing(2, "easeOut")).toBe(1);
    expect(easeOutCubic(0.5)).toBe(0.875);
  });

  it("backOut 冲过终点再回落", () => {
    expect(applyEasing(0, "backOut")).toBeCloseTo(0);
    expect(applyEasing(1, "backOut")).toBeCloseTo(1);
    expect(applyEasing(0.6, "backOut")).toBeGreaterThan(1);
  });
});
