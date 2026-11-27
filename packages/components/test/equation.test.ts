import { describe, expect, it } from "vitest";
import type { KernelNode, TermBox } from "@aniany/contracts";
import { equationRecipe } from "../src/index";

const SIZE = { width: 100, height: 24 };

const ctx = (terms: TermBox[] | undefined) => ({
  entityId: "s1:eq",
  ref: (localId: string) => (localId === "root" ? "s1:eq" : `s1:eq#${localId}`),
  ...(terms ? { typesetMath: () => ({ assetRef: "<svg/>", terms, size: SIZE }) } : {}),
});

const term = (id: string, x: number, extra: Partial<TermBox> = {}): TermBox => ({
  id,
  text: id,
  bbox: { x, y: 0, width: 10, height: 20 },
  assetRef: `<svg data-term="${id}"/>`,
  ...extra,
});

function children(node: KernelNode): KernelNode[] {
  if (node.kind !== "group") throw new Error("公式应为 group");
  return node.children;
}

function leafOf(node: KernelNode) {
  const inner = node.kind === "transform" ? node.child : node;
  if (inner.kind !== "leaf") throw new Error("term 应为 leaf");
  return inner;
}

describe("公式组件：term 用 path 还是 image", () => {
  it("term 发 path 并按 bbox.x 定位", () => {
    const node = equationRecipe().expand({ latex: "x" }, ctx([term("t0", 0, { d: "M0 0L10 10Z" }), term("t1", 30, { d: "M0 0L5 5Z" })]));
    const kids = children(node);
    expect(kids).toHaveLength(2);
    expect(leafOf(kids[0]!).shape).toEqual({ kind: "path", d: "M0 0L10 10Z" });
    expect(kids[1]).toMatchObject({ kind: "transform", matrix: { e: 30 } });
  });

  it("压平不了单独退回 image", () => {
    const node = equationRecipe().expand({ latex: "x" }, ctx([term("t0", 0, { d: "M0 0L10 10Z" }), term("t1", 30)]));
    const kids = children(node);
    expect(leafOf(kids[0]!).shape.kind).toBe("path");
    expect(leafOf(kids[1]!).shape).toEqual({ kind: "image", assetRef: '<svg data-term="t1"/>' });
  });

  it("空 d 仍是 path，只是不画", () => {
    const node = equationRecipe().expand({ latex: "x" }, ctx([term("t0", 0, { d: "" })]));
    expect(leafOf(children(node)[0]!).shape).toEqual({ kind: "path", d: "" });
  });

  it("term 用 token 填充", () => {
    const node = equationRecipe().expand({ latex: "x" }, ctx([term("t0", 0, { d: "M0 0L1 1Z" })]));
    expect(leafOf(children(node)[0]!).paint).toEqual([{ kind: "fill", token: "text.primary" }]);
  });

  it("没有 typeset 时退化为整图 image", () => {
    const node = equationRecipe().expand({ latex: "2x+3=7" }, ctx(undefined));
    const leaf = leafOf(node);
    expect(leaf.shape).toEqual({ kind: "image", assetRef: "formula:2x+3=7" });
  });
});
