import { describe, expect, it } from "vitest";
import type { KernelNode, RecipeContext } from "@aniany/contracts";
import { mechanicsDiagram, mechanicsRecipe } from "../src/index";

const ctx: RecipeContext = {
  entityId: "s1:n1",
  ref: (localId, part) => (localId === "root" ? "s1:n1" : `s1:n1#${localId}${part ? `#${part}` : ""}`),
};

function findNode(node: KernelNode, id: string): KernelNode | undefined {
  if ((node.kind === "group" || node.kind === "leaf") && node.id === id) return node;
  if (node.kind === "group") {
    for (const child of node.children) {
      const hit = findNode(child, id);
      if (hit) return hit;
    }
  } else if (node.kind === "transform") {
    return findNode(node.child, id);
  }
  return undefined;
}

function findTransform(node: KernelNode, childId: string): Extract<KernelNode, { kind: "transform" }> | undefined {
  if (node.kind === "transform") {
    if ((node.child as { id?: string }).id === childId) return node;
    return findTransform(node.child, childId);
  }
  if (node.kind === "group") {
    for (const child of node.children) {
      const hit = findTransform(child, childId);
      if (hit) return hit;
    }
  }
  return undefined;
}

describe("力学示意图", () => {
  const spec = mechanicsDiagram({
    width: 400,
    height: 240,
    wheel: { at: { x: 120, y: 180 } },
    forces: [{ id: "f1", at: { x: 120, y: 180 }, angle: -90, magnitude: 1.5 }],
  });

  it("组图生成三种符号", () => {
    expect(spec.symbols.map((s) => s.ref)).toEqual(["wheel", "ground", "forceArrow"]);
    expect(spec.symbols[2]).toMatchObject({ id: "f1", rotate: -90, scale: 1.5 });
  });

  it("力箭头保留基础矩阵", () => {
    const tree = mechanicsRecipe().expand(spec, ctx);
    expect(findNode(tree, "s1:n1#wheel")?.kind).toBe("group");
    expect(findNode(tree, "s1:n1#f1")?.kind).toBe("group");

    const transform = findTransform(tree, "s1:n1#f1")!;
    // T(120,180) · R(-90°) · S(1.5)
    expect(transform.matrix.a).toBeCloseTo(0);
    expect(transform.matrix.b).toBeCloseTo(-1.5);
    expect(transform.matrix.c).toBeCloseTo(1.5);
    expect(transform.matrix.d).toBeCloseTo(0);
    expect(transform.matrix.e).toBeCloseTo(120);
    expect(transform.matrix.f).toBeCloseTo(180);
  });

  it("力大小必须为正", () => {
    const bad = { ...spec, symbols: spec.symbols.map((s) => (s.ref === "forceArrow" ? { ...s, scale: 0 } : s)) };
    const issues = mechanicsRecipe().validate?.(bad) ?? [];
    expect(issues.some((i) => i.code === "MECHANICS_INVALID_FORCE")).toBe(true);
  });

  it("竖直力标注不压住箭头", () => {
    const vertical = mechanicsDiagram({ forces: [{ id: "n", angle: -90, label: "N" }] });
    const issues = mechanicsRecipe().validate?.(vertical) ?? [];
    expect(issues.some((i) => i.code === "DIAGRAM_LABEL_OVERLAP")).toBe(false);
  });

  it("水平力标注不压住斜面", () => {
    const sloped = mechanicsDiagram({ incline: { angleDeg: 30 }, forces: [{ id: "fc", angle: 0, label: "F_c" }] });
    const issues = mechanicsRecipe().validate?.(sloped) ?? [];
    expect(issues.some((i) => i.code === "DIAGRAM_LABEL_OVERLAP")).toBe(false);
  });
});
