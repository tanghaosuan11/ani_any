import { describe, expect, it } from "vitest";
import { narrationFontFit, narrationRate } from "../src/index";

describe("旁白倍速", () => {
  it("语音与槽等长时不调速", () => {
    expect(narrationRate(3000, 3000)).toBe(1);
  });

  it("语音偏长时加快", () => {
    expect(narrationRate(3600, 3000)).toBeCloseTo(1.2);
  });

  it("语音偏短时放慢", () => {
    expect(narrationRate(3200, 3600)).toBeCloseTo(0.889);
  });

  it("加快不超过 1.25", () => {
    expect(narrationRate(9000, 3000)).toBe(1.25);
  });

  it("放慢不低于 0.85", () => {
    expect(narrationRate(2700, 3600)).toBe(0.85);
  });

  it("实际时长为 0 时不调速", () => {
    expect(narrationRate(0, 3000)).toBe(1);
  });

  it("槽长为 0 时不调速", () => {
    expect(narrationRate(3000, 0)).toBe(1);
  });
});

describe("字幕字号", () => {
  it("短句保持原字号", () => {
    expect(narrationFontFit("短句", 32, 1920)).toBe(32);
  });

  it("三行内保持原字号", () => {
    expect(narrationFontFit("字".repeat(60), 32, 1920)).toBe(32);
  });

  it("超三行才缩小", () => {
    expect(narrationFontFit("字".repeat(200), 32, 1920)).toBeCloseTo(23.6, 1);
  });

  it("最少缩到 50%", () => {
    expect(narrationFontFit("字".repeat(600), 32, 1920)).toBe(16);
  });

  it("空文本不处理", () => {
    expect(narrationFontFit("", 32, 1920)).toBe(32);
  });

  it("没有视口宽度不处理", () => {
    expect(narrationFontFit("字".repeat(60), 32, 0)).toBe(32);
  });
});
