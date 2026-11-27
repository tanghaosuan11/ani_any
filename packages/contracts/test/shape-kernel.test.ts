import { describe, expect, it } from "vitest";
import { KernelNodeSchema, ShapeSchema } from "../src/index";

/** 一个展示「组合」能力的正例：公式(SVG) 经 transform 放进 group，被圆角矩形裁剪。 */
const composed: unknown = {
  kind: "group",
  id: "derive-step",
  clip: { kind: "rect", size: { width: 240, height: 64 }, corner: 12 },
  children: [
    {
      kind: "transform",
      matrix: { a: 1, b: 0, c: 0, d: 1, e: 12, f: 12 },
      child: {
        kind: "leaf",
        id: "eq",
        shape: {
          kind: "image",
          assetRef: "asset:eq-2x3",
          terms: [
            { id: "lhs", text: "x", bbox: { x: 0, y: 0, width: 60, height: 24 } },
            { id: "rhs", text: "3", bbox: { x: 80, y: 0, width: 40, height: 24 } },
          ],
        },
        paint: [{ kind: "fill", token: "text.primary" }],
      },
    },
  ],
};

describe("shape-kernel 合同", () => {
  it("嵌套内核树可解析", () => {
    expect(KernelNodeSchema.safeParse(composed).success).toBe(true);
  });

  it("shape 五种几何都合法", () => {
    const shapes = [
      { kind: "rect", size: { width: 10, height: 10 }, corner: 4 },
      { kind: "ellipse", size: { width: 10, height: 10 } },
      { kind: "path", d: "M0 0 L10 10" },
      { kind: "text", runs: [{ text: "hi", style: { weight: "bold" } }] },
      { kind: "image", assetRef: "asset:x", terms: [{ id: "a", text: "a", bbox: { x: 0, y: 0, width: 1, height: 1 } }] },
    ];
    for (const s of shapes) expect(ShapeSchema.safeParse(s).success).toBe(true);
  });

  it("反例：未知 kind 被拒绝", () => {
    expect(KernelNodeSchema.safeParse({ kind: "bool", op: "union" }).success).toBe(false);
  });

  it("反例：text 必须有至少一个 run", () => {
    expect(ShapeSchema.safeParse({ kind: "text", runs: [] }).success).toBe(false);
  });
});
