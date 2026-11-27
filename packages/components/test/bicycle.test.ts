import { describe, expect, it } from "vitest";
import type { DistanceConstraint, KernelNode, RecipeContext } from "@aniany/contracts";
import { solveGraph } from "@aniany/figures";
import { bicycleDiagram, bicycleGraph, bicycleRecipe, bicycleSymbols, graphToDiagramSpec } from "../src/index";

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

describe("单车示意图（参数化模板）", () => {
  const spec = bicycleDiagram();

  it("生成两个车轮 + 车架连杆 + 曲柄", () => {
    expect(spec.symbols.filter((s) => s.ref === "bikeWheel")).toHaveLength(2);
    expect(spec.symbols.some((s) => s.id === "crank")).toBe(true);
    expect(spec.connectors?.map((c) => c.id)).toEqual(
      expect.arrayContaining(["seatstay", "chainstay", "seattube", "toptube", "downtube", "fork", "chain"])
    );
  });

  it("展开后轮子/曲柄/链条都有可动画 id", () => {
    const tree = bicycleRecipe().expand(spec, ctx);
    expect(findNode(tree, "s1:n1#rear")?.kind).toBe("group");
    expect(findNode(tree, "s1:n1#front")?.kind).toBe("group");
    expect(findNode(tree, "s1:n1#crank")?.kind).toBe("group");
    expect(findNode(tree, "s1:n1#chain")?.kind).toBe("leaf");
  });

  it("少于两个车轮 → 领域校验报错", () => {
    const bad = { ...spec, symbols: spec.symbols.filter((s) => s.id !== "front") };
    const issues = bicycleRecipe().validate?.(bad) ?? [];
    expect(issues.some((i) => i.code === "BICYCLE_MISSING_WHEELS")).toBe(true);
  });
});

describe("单车图模型（约束求解）", () => {
  const graph = bicycleGraph({ width: 440, height: 280, wheelbase: 230 });

  it("求解把前轮拉回目标轴距", () => {
    const before = graph.parts.find((p) => p.id === "front")!.at;
    const solved = solveGraph(graph, bicycleSymbols, { iterations: 240, tolerance: 0.02 });
    const p = (id: string) => solved.parts.find((x) => x.id === id)!.at;
    const d = (a: { x: number; y: number }, b: { x: number; y: number }) => Math.hypot(b.x - a.x, b.y - a.y);

    // 前轮初值故意左偏 8% 轴距，求解器把它推回去。
    expect(Math.abs(p("front").x - before.x)).toBeGreaterThan(5);
    expect(d(p("rear"), p("front"))).toBeCloseTo(230, 0);

    for (const id of ["seatstay", "chainstay", "seattube", "toptube", "downtube", "fork"]) {
      const c = graph.constraints.find((x) => x.id === id) as DistanceConstraint;
      expect(d(p(c.a.part), p(c.b.part)), id).toBeCloseTo(c.length!, 0);
    }
    expect(solved.diagnostics.some((x) => x.severity === "error")).toBe(false);
  });

  it("求解确定性：同图同结果", () => {
    const a = solveGraph(graph, bicycleSymbols, { iterations: 240, tolerance: 0.02 });
    const b = solveGraph(graph, bicycleSymbols, { iterations: 240, tolerance: 0.02 });
    expect(a.parts).toEqual(b.parts);
  });

  it("求解位置 + render 转 connector", () => {
    const solved = solveGraph(graph, bicycleSymbols, { iterations: 240, tolerance: 0.02 });
    const spec = graphToDiagramSpec(graph, solved.parts, { canvas: graph.canvas });
    const front = solved.parts.find((p) => p.id === "front")!;
    expect(spec.symbols.find((s) => s.id === "front")?.at).toEqual(front.at);
    expect(spec.connectors?.some((c) => c.id === "fork")).toBe(true);
    expect(spec.connectors?.some((c) => c.id === "chain")).toBe(true);
    expect(spec.connectors?.find((c) => c.id === "chain")?.style?.dash).toEqual([5, 3]);
  });

  it("bicycleDiagram 输出确定性", () => {
    expect(bicycleDiagram()).toEqual(bicycleDiagram());
  });
});
