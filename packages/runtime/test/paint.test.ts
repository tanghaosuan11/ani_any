import { describe, expect, it } from "vitest";
import { LINE_HEIGHT_RATIO } from "@aniany/core";
import { parseShadow, resolveNarrationStyle, resolvePaint, resolveTextStyle, textBox, themeColors, type Theme } from "../src/index";

const theme = (tokens: Record<string, string>, sizes: Record<string, number> = {}): Theme => ({
  resolve: (token) => tokens[token],
  fontSize: (token) => sizes[token],
});

describe("画法解析（各渲染端共用的取值规则）", () => {
  it("主题缺高亮 / 描边色时用固定兜底色", () => {
    expect(themeColors(theme({}))).toEqual({ highlight: "#4c9aff", highlightFill: "rgba(76,154,255,0.10)", fallbackStroke: "#8b8b9e" });
    expect(themeColors(theme({ "line.strong": "#111" })).fallbackStroke).toBe("#111");
  });

  it("五种样式按 token 解析", () => {
    const t = theme({ "fill.soft": "#eee", "line.strong": "#333", "gradient.surface": " #fff | #000 ", "gradient.bad": "#fff", "shadow.soft": "0 2px 4px #000" });
    expect(
      resolvePaint(
        [
          { kind: "fill", token: "fill.soft" },
          { kind: "stroke", token: "line.strong", width: 2, dash: [4, 2] },
          { kind: "gradient", token: "gradient.surface" },
          { kind: "shadow", token: "shadow.soft" },
        ],
        t
      )
    ).toEqual({
      fill: "#eee",
      stroke: "#333",
      hasStroke: true,
      strokeWidth: 2,
      dash: [4, 2],
      gradient: ["#fff", "#000"],
      shadow: { x: 0, y: 2, blur: 4, color: "#000" },
    });
    expect(resolvePaint([{ kind: "gradient", token: "gradient.bad" }], t)).toEqual({ hasStroke: false });
  });

  it("阴影颜色前后皆可，单位可省", () => {
    expect(parseShadow("0 6px 18px rgba(31, 36, 48, 0.14)")).toEqual({ x: 0, y: 6, blur: 18, color: "rgba(31, 36, 48, 0.14)" });
    expect(parseShadow("rgb(6, 7, 8) 0px 0px 2px")).toEqual({ x: 0, y: 0, blur: 2, color: "rgb(6, 7, 8)" });
    expect(parseShadow("-1.5px .5px #000")).toEqual({ x: -1.5, y: 0.5, blur: 0, color: "#000" });
    expect(parseShadow("0 2px 4px")).toBeUndefined();
    expect(parseShadow("2px #000")).toBeUndefined();
    expect(parseShadow("1px 2px 3px 4px 5px #000")).toBeUndefined();
  });

  it("字幕按 uiScale 与主题取值", () => {
    const t: Theme = {
      resolve: (token) => ({ "narration.color": "#fff", "narration.background": "#000", "narration.shadow": "0 0 2px #111" })[token],
      fontSize: (token) => (token === "narration" ? 15 : undefined),
      fontFamily: (token) => (token === "text.body" ? "Body" : undefined),
    };
    expect(resolveNarrationStyle(t, 1.5)).toEqual({
      color: "#fff",
      background: "#000",
      shadow: { x: 0, y: 0, blur: 2, color: "#111" },
      fontSize: 23,
      fontFamily: "Body",
    });
    expect(resolveNarrationStyle(theme({}), 2)).toEqual({});
  });

  it("有描边无颜色时 stroke 留空", () => {
    expect(resolvePaint([{ kind: "stroke", token: "no.such", dash: [] }], theme({}))).toEqual({ hasStroke: true });
  });

  it("字号与分隔线颜色按优先级取值", () => {
    const t = theme({}, { "text.title": 40, "text.body": 20 });
    const text = (style?: Record<string, unknown>) => ({ kind: "text" as const, runs: [{ text: "x" }], ...(style ? { style } : {}) });
    expect(resolveTextStyle(text({ token: "text.title", fontSize: 12 }), t, undefined).fontSize).toBe(12);
    expect(resolveTextStyle(text({ token: "text.title" }), t, undefined).fontSize).toBe(40);
    expect(resolveTextStyle(text(), t, undefined).fontSize).toBe(20);
    expect(resolveTextStyle(text({ divider: true }), t, "#123").dividerColor).toBe("#123");
    expect(resolveTextStyle(text({ divider: true }), theme({ "accent.primary": "#00f" }), "#123").dividerColor).toBe("#00f");
    expect(resolveTextStyle(text({ divider: true }), t, undefined).dividerColor).toBe("#5b9dff");
  });
});

describe("文字渲染口径（后端共用）", () => {
  it("无 lineHeight 用行盒倍数", () => {
    const text = (style?: Record<string, unknown>) => ({ kind: "text" as const, runs: [{ text: "九品中正制" }], ...(style ? { style } : {}) });
    expect(textBox(text({ token: "text.label" }), theme({}, { "text.label": 18 }), undefined).lineHeight).toBe(LINE_HEIGHT_RATIO);
    expect(textBox(text({ fontSize: 22, lineHeight: 1.409 }), theme({}), undefined).lineHeight).toBe(1.409);
  });

  it("字体族按逗号拆开，供货架逐字形回退", () => {
    const t: Theme = { resolve: () => undefined, fontFamily: () => "Menlo, PingFang SC" };
    expect(textBox({ kind: "text", runs: [{ text: "x" }] }, t, undefined).families).toEqual(["Menlo", "PingFang SC"]);
  });

  it("文本拼起来、字号与样式同源", () => {
    const t = theme({}, { "text.label": 18 });
    const shape = { kind: "text" as const, runs: [{ text: "九品" }, { text: "中正制" }], style: { token: "text.label" } };
    const box = textBox(shape, t, undefined);
    expect(box.text).toBe("九品中正制");
    expect(box.fontSize).toBe(18);
    expect(box.weight).toBe("normal");
  });
});
