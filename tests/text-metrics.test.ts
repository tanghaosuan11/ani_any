import { describe, expect, it } from "vitest";
import { DEFAULT_LABEL_FONT_SIZE, FONT_METRICS_PROFILE, LINE_HEIGHT_RATIO, TYPE_SCALE, measureText } from "@aniany/core";
import { approximateTextMeasurer } from "@aniany/figures";

describe("共享文本测量", () => {
  it("CJK 全角 / 多行 / 确定性", () => {
    expect(measureText("电池", { fontSize: 18 })).toEqual({ width: 36, height: 25 });
    expect(measureText("a\nb", { fontSize: 10, lineHeight: 14 })).toEqual({ width: 6, height: 28 });
    expect(measureText("同一输入")).toEqual(measureText("同一输入"));
  });

  it("字宽按舞台字体实测", () => {
    expect(measureText("Mi0.", { fontSize: 10 }).width).toBe(24);
    expect(measureText(" ", { fontSize: 100 }).width).toBe(23);
    expect(measureText("“”•，—", { fontSize: 10 }).width).toBe(50);
    // 越界案例：4 个弯引号 + 项目符号此前按 0.55em 估算，少算 2em 以上。
    expect(measureText("• C“只有”“一并”", { fontSize: 10 }).width).toBe(Math.ceil(10 + 2.24 + 6 + 40 + 40));
  });

  it("label 测量与 core 共用实现", () => {
    expect(approximateTextMeasurer("电池")).toEqual(measureText("电池", { fontSize: DEFAULT_LABEL_FONT_SIZE }));
  });

  it("字号/行高/测量 profile 只有一个来源", () => {
    expect(DEFAULT_LABEL_FONT_SIZE).toBe(TYPE_SCALE.label);
    expect(FONT_METRICS_PROFILE).toBe(`font-metrics/2@${TYPE_SCALE.body}px`);
    expect(measureText("电池")).toEqual({
      width: TYPE_SCALE.body * 2,
      height: Math.round(TYPE_SCALE.body * LINE_HEIGHT_RATIO),
    });
  });
});
