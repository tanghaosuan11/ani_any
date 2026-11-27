import { describe, expect, it } from "vitest";
import type { FigureGraph } from "@aniany/contracts";
import type { FigureLayoutResult } from "@aniany/figures";
import { figureToDiagramSpec } from "../src/index";

const graph: FigureGraph = {
  schemaVersion: "figure-graph/1",
  domain: "circuit",
  archetype: "schematic",
  nodes: [
    { id: "b1", kind: "component", symbol: "battery", ports: ["a", "b"] },
    { id: "r1", kind: "component", symbol: "resistor", ports: ["a", "b"] },
  ],
  edges: [
    { id: "w1", from: { node: "b1", port: "b" }, to: { node: "r1", port: "a" }, kind: "wire", style: { stroke: "accent.primary", width: "2", dash: "6,4" } },
  ],
  annotations: [{ id: "a1", target: { node: "r1" }, text: "R", placement: "below" }],
};

const layout: FigureLayoutResult = {
  nodes: [
    { id: "b1", at: { x: 80, y: 100 } },
    { id: "r1", at: { x: 240, y: 100 } },
  ],
  canvas: { width: 400, height: 200 },
  diagnostics: [],
};

describe("figureToDiagramSpec（schematic 适配器）", () => {
  it("图节点与边映射成部件", () => {
    const result = figureToDiagramSpec(graph, layout);
    expect(result.diagnostics).toEqual([]);
    expect(result.spec.symbols).toHaveLength(2);
    expect(result.spec.symbols[0]).toMatchObject({ id: "b1", ref: "battery", at: { x: 80, y: 100 } });
    expect(result.spec.connectors).toHaveLength(1);
    expect(result.spec.connectors![0]).toMatchObject({
      id: "w1",
      from: { ref: "b1", pin: "b" },
      to: { ref: "r1", pin: "a" },
      route: "orthogonal",
      style: { stroke: "accent.primary", width: 2, dash: [6, 4] },
    });
    expect(result.spec.labels).toEqual([{ id: "a1", at: { x: 240, y: 128 }, text: "R" }]);
  });

  it("有 label 时直接用其坐标", () => {
    const result = figureToDiagramSpec(graph, {
      ...layout,
      labels: [{ id: "a1", at: { x: 300, y: 40 }, width: 20, height: 25 }],
    });
    expect(result.spec.labels).toEqual([{ id: "a1", at: { x: 300, y: 40 }, text: "R" }]);
  });

  it("布局主动跳过 label 时不再固定偏移", () => {
    const result = figureToDiagramSpec(graph, { ...layout, labels: [] });
    expect(result.spec.labels).toBeUndefined();
  });

  it("缺 port 用默认引脚并警告", () => {
    const g: FigureGraph = { ...graph, edges: [{ id: "w1", from: { node: "b1" }, to: { node: "r1", port: "a" }, kind: "wire" }] };
    const result = figureToDiagramSpec(g, layout, { defaultPin: "n" });
    expect(result.spec.connectors![0]!.from.pin).toBe("n");
    expect(result.diagnostics.some((d) => d.code === "FIGURE_DEFAULT_PORT" && d.severity === "warning")).toBe(true);
  });

  it("node 缺 symbol 时跳过", () => {
    const g: FigureGraph = { ...graph, nodes: [{ id: "x", kind: "node" }] };
    const result = figureToDiagramSpec(g, { nodes: [{ id: "x", at: { x: 0, y: 0 } }], canvas: { width: 100, height: 100 }, diagnostics: [] });
    expect(result.spec.symbols).toHaveLength(0);
    expect(result.diagnostics.some((d) => d.code === "FIGURE_MISSING_SYMBOL" && d.severity === "error")).toBe(true);
  });

  it("长标注放到画布下方的说明带", () => {
    const g: FigureGraph = {
      ...graph,
      annotations: [{ id: "a1", target: { node: "r1" }, text: "串联回路电流相同", placement: "above" }],
    };
    const result = figureToDiagramSpec(g, layout);
    expect(result.spec.canvas.height).toBeGreaterThan(200);
    expect(result.spec.labels?.map((label) => label.text)).toEqual(["串联回路电流相同"]);
    expect(result.spec.labels![0]!.at.y).toBeGreaterThanOrEqual(200);
  });

  it("forward 映射 arrow=end", () => {
    const g: FigureGraph = { ...graph, edges: [{ ...graph.edges![0]!, direction: "forward" }] };
    const result = figureToDiagramSpec(g, layout);
    expect(result.spec.connectors![0]!.arrow).toBe("end");
  });
});
