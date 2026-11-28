import { describe, expect, it } from "vitest";
import type { KernelNode } from "@aniany/contracts";
import { LINE_HEIGHT_RATIO, TYPE_SCALE, measureText } from "@aniany/core";
import { boardRecipe, type BoardProps } from "../src/index";

const ctx = (maxWidth?: number) => ({
  entityId: "s1:board",
  ref: (localId: string) => (localId === "root" ? "s1:board" : `s1:board#${localId}`),
  ...(maxWidth !== undefined ? { maxWidth } : {}),
});

const LINE = Math.round(TYPE_SCALE.body * LINE_HEIGHT_RATIO);
const width = (s: string) => measureText(s, { fontSize: TYPE_SCALE.body }).width;

const PROPS: BoardProps = {
  blocks: [
    { id: "stem", text: "院长发现本院生效裁判确有错误，应提交审判委员会讨论决定。" },
    { id: "opt-A", text: "A 可由院长决定启动再审" },
    { id: "opt-B", text: "B 应另行组成合议庭进行审理" },
  ],
  marks: [{ id: "m-B", block: "opt-B", start: 2, end: 9 }],
};

/** 展开结果里每个文字叶子的（文字, 纵向位置）。 */
function textLines(node: KernelNode): Array<{ text: string; y: number }> {
  if (node.kind !== "group") return [];
  return node.children.flatMap((child) =>
    child.kind === "transform" && child.child.kind === "leaf" && child.child.shape.kind === "text"
      ? [{ text: child.child.shape.runs.map((r) => r.text).join(""), y: child.matrix.f }]
      : []
  );
}

describe("题板组件（visual.board）", () => {
  it("块间留出间距，测量与展开一致", () => {
    const board = boardRecipe();
    const size = board.measure!(PROPS, {})!;
    const lines = textLines(board.expand(PROPS, ctx()));
    const gap = Math.round(LINE * 0.75);
    expect(lines.map((l) => l.y)).toEqual([0, LINE + gap, 2 * LINE + 2 * gap]);
    expect(size.height).toBe(3 * LINE + 2 * gap + 8);
  });

  it("块内区间相对组件左上角", () => {
    const parts = boardRecipe().measure!(PROPS, {})!.parts!;
    expect(Object.keys(parts)).toEqual(["stem", "opt-A", "opt-B", "m-B"]);
    const gap = Math.round(LINE * 0.75);
    // 字面框：高 = 字号，在行格内垂直居中。
    const glyphTop = (LINE - TYPE_SCALE.body) / 2;
    expect(parts["m-B"]).toEqual([{ x: width("B "), y: 2 * LINE + 2 * gap + glyphTop, width: width("应另行组成合议"), height: TYPE_SCALE.body }]);
  });

  it("区间跨行时给出多个框；换行宽度与展开同源", () => {
    const maxWidth = width("院长发现本院生效裁判确有错误，") + 24;
    const board = boardRecipe();
    const parts = board.measure!(PROPS, { maxWidth })!.parts!;
    const stemLines = textLines(board.expand(PROPS, ctx(maxWidth))).filter((l) => l.y < LINE * 2);
    expect(stemLines.length).toBe(2);
    expect(parts["stem"]!.length).toBe(2);
    expect(parts["stem"]!.map((r) => r.y)).toEqual(stemLines.map((l) => l.y + (LINE - TYPE_SCALE.body) / 2));
  });

  it("文字行高对齐行格高度", () => {
    const node = boardRecipe().expand(PROPS, ctx());
    if (node.kind !== "group") throw new Error("应为 group");
    const leaf = node.children[0]!;
    if (leaf.kind !== "transform" || leaf.child.kind !== "leaf" || leaf.child.shape.kind !== "text") throw new Error("应为文字叶子");
    expect(leaf.child.shape.style?.lineHeight).toBeCloseTo(LINE / TYPE_SCALE.body);
  });

  it("坏区间被忽略，parts 列出子部件", () => {
    const props: BoardProps = { ...PROPS, marks: [{ id: "bad", block: "nope", start: 0, end: 1 }] };
    expect(boardRecipe().measure!(props, {})!.parts!["bad"]).toBeUndefined();
    expect(boardRecipe().parts!(PROPS).map((p) => p.name)).toEqual(["stem", "opt-A", "opt-B", "m-B"]);
  });

  it("底板内移内容并在最下层绘制", () => {
    const plain = boardRecipe().measure!(PROPS, { maxWidth: 400 })!;
    const panel = boardRecipe().measure!({ ...PROPS, panel: true }, { maxWidth: 400 + 120 })!;
    expect([panel.width - plain.width, panel.height - plain.height]).toEqual([120, 120]);
    const shift = (name: string) => [panel.parts![name]![0]!.x - plain.parts![name]![0]!.x, panel.parts![name]![0]!.y - plain.parts![name]![0]!.y];
    expect(shift("m-B")).toEqual([60, 60]);
    const tree = boardRecipe().expand({ ...PROPS, panel: true }, ctx(520));
    if (tree.kind !== "group") throw new Error("应为 group");
    expect(tree.children[0]).toMatchObject({ kind: "leaf", shape: { kind: "rect", size: { width: panel.width, height: panel.height } } });
    expect(boardRecipe().expand(PROPS, ctx(400)).kind === "group" && (boardRecipe().expand(PROPS, ctx(400)) as { children: KernelNode[] }).children[0]!.kind).toBe("transform");
  });

  it("底板多块时画分隔线", () => {
    const tree = boardRecipe().expand({ ...PROPS, panel: true }, ctx(520));
    if (tree.kind !== "group") throw new Error("应为 group");
    expect(tree.children[1]).toMatchObject({ kind: "transform", child: { kind: "leaf", shape: { kind: "rect" } } });
  });
});
