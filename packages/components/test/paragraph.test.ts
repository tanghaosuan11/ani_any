import { describe, expect, it } from "vitest";
import { textRecipe } from "@aniany/contracts/testing";
import { LINE_HEIGHT_RATIO, TYPE_SCALE, measureText } from "@aniany/core";
import { paragraphRecipe } from "../src/index";

const ctx = (maxWidth?: number) => ({
  entityId: "s1:n",
  ref: (localId: string, part?: string) => (localId === "root" ? "s1:n" : `s1:n#${localId}${part ? `#${part}` : ""}`),
  ...(maxWidth !== undefined ? { maxWidth } : {}),
});

const LONG = "院长发现本院生效裁判确有错误，应提交审判委员会讨论决定，不能由院长直接决定启动再审。";

describe("段落组件（visual.text）", () => {
  it("单行展开与 textRecipe 一致", () => {
    const variants = [
      { text: "两边同时减去 3" },
      { text: "01 · 观察方程", styleToken: "text.title", weight: "bold", colorToken: "accent.primary", divider: true },
    ];
    for (const props of variants) {
      expect(paragraphRecipe().expand(props, ctx(2000))).toEqual(textRecipe("text").expand(props, ctx(2000)));
    }
  });

  it("单行测量与编译期公式一致", () => {
    const m = measureText("两边同时减去 3", { fontSize: TYPE_SCALE.body });
    expect(paragraphRecipe().measure!({ text: "两边同时减去 3" }, { maxWidth: 2000 })).toEqual({ width: m.width + 24, height: m.height + 8 });
  });

  it("折行后每行一个叶子", () => {
    const maxWidth = 400;
    const size = paragraphRecipe().measure!({ text: LONG }, { maxWidth })!;
    expect(size.width).toBeLessThanOrEqual(maxWidth);
    const node = paragraphRecipe().expand({ text: LONG }, ctx(maxWidth));
    expect(node.kind).toBe("group");
    if (node.kind !== "group") return;
    expect(node.children.length).toBeGreaterThan(1);
    const lineHeight = Math.round(TYPE_SCALE.body * LINE_HEIGHT_RATIO);
    expect(size.height).toBe(node.children.length * lineHeight + 8);
    // 各行拼起来就是原文（不丢字）。
    const joined = node.children
      .map((child) => (child.kind === "transform" && child.child.kind === "leaf" && child.child.shape.kind === "text" ? child.child.shape.runs[0]!.text : ""))
      .join("");
    expect(joined).toBe(LONG);
  });

  it("没有换行宽度时不折行", () => {
    expect(paragraphRecipe().expand({ text: LONG }, ctx()).kind).toBe("leaf");
  });
});
