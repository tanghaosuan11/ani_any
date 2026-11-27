import { describe, expect, it } from "vitest";
import type { KernelNode } from "@aniany/contracts";
import { geometryRecipe, type GeometryProps } from "../src/index";

const ctx = { entityId: "s1:n", ref: (localId: string) => `s1:n#${localId}` };
const props: GeometryProps = {
  viewBox: { width: 400, height: 300 },
  points: [
    { id: "A", x: 40, y: 40, label: "A" },
    { id: "B", x: 340, y: 40, label: "B" },
    { id: "C", x: 40, y: 240, label: "C" },
  ],
  segments: [
    { from: "A", to: "B", label: "3" },
    { from: "C", to: "A" },
  ],
  circles: [{ center: "A", radius: 60 }],
  polygons: [{ points: ["A", "B", "C"], fill: true }],
};

function ids(node: KernelNode, out: string[] = []): string[] {
  if (node.kind !== "transform" && node.id) out.push(node.id);
  if (node.kind === "group") for (const child of node.children) ids(child, out);
  if (node.kind === "transform") ids(node.child, out);
  return out;
}

describe("几何图组件（visual.geometry）", () => {
  it("声明几何能力并给出画布尺寸", () => {
    const recipe = geometryRecipe();
    expect(recipe.implements).toContain("visual.geometry");
    expect(recipe.measure!(props)).toEqual({ width: 456, height: 356 });
  });

  it("点、线段、圆、多边形都可寻址", () => {
    const kernelIds = ids(geometryRecipe().expand(props, ctx));
    for (const id of ["point-A", "point-B", "point-C", "segment-0", "segment-1", "circle-0", "polygon-0", "point-A-label"]) {
      expect(kernelIds).toContain(`s1:n#${id}`);
    }
  });

  it("数学坐标 y 向上", () => {
    const root = geometryRecipe().expand(props, ctx);
    if (root.kind !== "group") throw new Error("应为 group");
    const pointB = root.children.find((child) => child.kind === "transform" && child.child.kind === "leaf" && child.child.id === "s1:n#point-B");
    if (!pointB || pointB.kind !== "transform") throw new Error("应有 B 点");
    expect(pointB.matrix.e).toBe(340 + 28 - 4);
    expect(pointB.matrix.f).toBe(28 + 300 - 40 - 4);
  });

  it("引用不存在的点报错", () => {
    const issues = geometryRecipe().validate!({ ...props, segments: [{ from: "A", to: "Z" }] });
    expect(issues.map((issue) => issue.code)).toEqual(["GEOMETRY_UNKNOWN_POINT"]);
  });
});
