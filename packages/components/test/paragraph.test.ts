import { describe, expect, it } from "vitest";
import type { KernelNode } from "@aniany/contracts";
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

  it("分句声明 sent 部件", () => {
    const parts = paragraphRecipe().parts?.({ text: "甲。乙。", sentences: ["甲", "乙"] }) ?? [];
    expect(parts).toEqual([
      { name: "sent-0", enter: "fade" },
      { name: "sent-1", enter: "fade" },
    ]);
  });

  it("单句不拆组", () => {
    const parts = paragraphRecipe().parts?.({ text: "只有一句。", sentences: ["只有一句"] }) ?? [];
    expect(parts).toEqual([]);
    expect(paragraphRecipe().expand({ text: "只有一句。", sentences: ["只有一句"] }, ctx(2000)).kind).toBe("leaf");
  });

  it("分句对不上时退回整块", () => {
    expect(paragraphRecipe().parts?.({ text: "原文", sentences: ["改写后", "另一句"] }) ?? []).toEqual([]);
  });

  it("叙述卡带面板与强调条", () => {
    const recipe = paragraphRecipe();
    const size = recipe.measure!({ text: "只有一句。", panel: true }, { maxWidth: 2000 })!;
    expect(size.width).toBeGreaterThan(0);
    expect(size.width).toBeLessThanOrEqual(860);
    const node = recipe.expand({ text: "只有一句。", panel: true }, ctx(2000));
    expect(node.kind).toBe("group");
    if (node.kind !== "group") return;
    expect(node.children[0]).toMatchObject({ kind: "leaf", id: "s1:n#panel" });
    expect(node.children[1]).toMatchObject({ kind: "transform" });
  });

  it("叙述卡仍按句分组", () => {
    const text = "第一句比较长，会折行。第二句继续。";
    const sentences = ["第一句比较长，会折行", "第二句继续"];
    const node = paragraphRecipe().expand({ text, sentences, panel: true }, ctx(500));
    expect(node.kind).toBe("group");
    if (node.kind !== "group") return;
    const groups = node.children.filter((child) => child.kind === "group").map((child) => child.id);
    expect(groups).toEqual(["s1:n#sent-0", "s1:n#sent-1"]);
    const texts: string[] = [];
    const walk = (candidate: KernelNode): void => {
      if (candidate.kind === "leaf" && candidate.shape.kind === "text") texts.push(candidate.shape.runs[0]!.text);
      else if (candidate.kind === "group") candidate.children.forEach(walk);
      else if (candidate.kind === "transform") walk(candidate.child);
    };
    walk(node);
    expect(texts.join("")).toBe(text);
  });

  it("按句分组仍拼回原文", () => {
    const text = "先看这个方程，它在两边都有未知数。移项，把未知数集中到一边。最后得到结果。";
    const sentences = ["先看这个方程，它在两边都有未知数", "移项，把未知数集中到一边", "最后得到结果"];
    const maxWidth = 300;
    const recipe = paragraphRecipe();
    const without = recipe.measure!({ text }, { maxWidth });
    const withSentences = recipe.measure!({ text, sentences }, { maxWidth });
    expect(withSentences).toEqual(without);
    const node = recipe.expand({ text, sentences }, ctx(maxWidth));
    expect(node.kind).toBe("group");
    if (node.kind !== "group") return;
    expect(node.children.map((child) => child.kind === "group" ? child.id : "")).toEqual([
      "s1:n#sent-0",
      "s1:n#sent-1",
      "s1:n#sent-2",
    ]);
    const texts: string[] = [];
    const walk = (candidate: KernelNode): void => {
      if (candidate.kind === "leaf" && candidate.shape.kind === "text") texts.push(candidate.shape.runs[0]!.text);
      else if (candidate.kind === "group") candidate.children.forEach(walk);
      else if (candidate.kind === "transform") walk(candidate.child);
    };
    walk(node);
    expect(texts.join("")).toBe(text);
  });
});
