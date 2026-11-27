import { describe, expect, it } from "vitest";
import type { FigureGraph } from "@aniany/contracts";
import { normalizeFigurePlan, validateFigureGraph } from "../src/index";

const portResolver = (symbol: string): string[] | undefined => {
  if (symbol === "battery" || symbol === "resistor") return ["a", "b"];
  return undefined;
};

const plan = {
  schemaVersion: "figure-plan/1" as const,
  domain: "circuit",
  archetype: "schematic" as const,
  entities: [
    { id: "b1", role: "battery", symbol: "battery" },
    { id: "r1", role: "resistor", symbol: "resistor" },
  ],
  relations: [{ id: "w1", from: { entity: "b1", port: "b" }, to: { entity: "r1", port: "a" }, kind: "wire" as const }],
  layout: { mode: "rail" as const, direction: "horizontal" as const },
};

describe("normalizeFigurePlan", () => {
  it("合法 plan 解析为 FigureGraph", () => {
    const result = normalizeFigurePlan(plan, { portResolver });
    expect(result.diagnostics).toEqual([]);
    const graph = result.graph!;
    expect(graph.nodes.map((n) => n.id)).toEqual(["b1", "r1"]);
    expect(graph.nodes[0]!.ports).toEqual(["a", "b"]);
    expect(graph.edges).toHaveLength(1);
    expect(graph.edges![0]).toMatchObject({ id: "w1", from: { node: "b1", port: "b" }, to: { node: "r1", port: "a" }, kind: "wire" });
    expect(graph.layoutHints).toEqual({ mode: "rail", direction: "horizontal" });
  });

  it("未知 port 记 UNKNOWN_PORT", () => {
    const bad = { ...plan, relations: [{ ...plan.relations[0]!, to: { entity: "r1", port: "nope" } }] };
    const result = normalizeFigurePlan(bad, { portResolver });
    expect(result.diagnostics.some((d) => d.code === "FIGURE_UNKNOWN_PORT")).toBe(true);
  });

  it("没有 portResolver 时不误报 port", () => {
    const result = normalizeFigurePlan(plan);
    expect(result.diagnostics.some((d) => d.code === "FIGURE_UNKNOWN_PORT")).toBe(false);
  });

  it("不存在的 entity → 报错并跳过该边", () => {
    const bad = { ...plan, relations: [{ ...plan.relations[0]!, to: { entity: "ghost", pin: "a" } }] };
    const result = normalizeFigurePlan(bad, { portResolver });
    expect(result.diagnostics.some((d) => d.code === "FIGURE_UNKNOWN_ENTITY")).toBe(true);
    expect(result.graph?.edges).toHaveLength(0);
  });

  it("重复 id 报错并去重", () => {
    const result = normalizeFigurePlan(
      {
        ...plan,
        entities: [...plan.entities, { id: "b1", symbol: "battery" }],
        relations: [...plan.relations, { ...plan.relations[0]! }],
      },
      { portResolver }
    );
    expect(result.diagnostics.filter((d) => d.code === "FIGURE_DUPLICATE_ID")).toHaveLength(2);
    expect(result.graph?.nodes).toHaveLength(2);
    expect(result.graph?.edges).toHaveLength(1);
  });

  it("自环记 SELF_LOOP 警告", () => {
    const result = normalizeFigurePlan(
      { ...plan, relations: [{ id: "loop", from: { entity: "b1", port: "a" }, to: { entity: "b1", port: "a" }, kind: "wire" }] },
      { portResolver }
    );
    expect(result.diagnostics.some((d) => d.code === "FIGURE_SELF_LOOP" && d.severity === "warning")).toBe(true);
  });

  it("entity.label 转 annotation", () => {
    const labeled = {
      ...plan,
      entities: plan.entities.map((e) => ({ ...e, label: e.id === "b1" ? "电池" : "电阻" })),
    };
    const result = normalizeFigurePlan(labeled, { portResolver });
    expect(result.diagnostics).toEqual([]);
    expect(result.graph?.annotations).toEqual([
      { id: "label-b1", target: { node: "b1" }, text: "电池", placement: "above" },
      { id: "label-r1", target: { node: "r1" }, text: "电阻", placement: "above" },
    ]);

    const explicit = normalizeFigurePlan(
      {
        ...labeled,
        annotations: [{ id: "a1", target: { entity: "b1" }, text: "电源", placement: "below" as const }],
      },
      { portResolver }
    );
    expect(explicit.graph?.annotations).toEqual([
      { id: "label-b1", target: { node: "b1" }, text: "电池", placement: "above" },
      { id: "label-r1", target: { node: "r1" }, text: "电阻", placement: "above" },
      { id: "a1", target: { node: "b1" }, text: "电源", placement: "below" },
    ]);

    const duplicate = normalizeFigurePlan(
      {
        ...labeled,
        annotations: [{ id: "a1", target: { entity: "b1" }, text: "电池" }],
      },
      { portResolver }
    );
    expect(duplicate.graph?.annotations).toEqual([
      { id: "label-r1", target: { node: "r1" }, text: "电阻", placement: "above" },
      { id: "a1", target: { node: "b1" }, text: "电池" },
    ]);
  });

  it("annotation 目标不存在时报错", () => {
    const result = normalizeFigurePlan(
      {
        ...plan,
        annotations: [{ id: "a1", target: { entity: "ghost" }, text: "x" }],
        interactions: [{ id: "i1", target: "ghost", trigger: "click", effect: "reveal" }],
      },
      { portResolver }
    );
    expect(result.diagnostics.filter((d) => d.code === "FIGURE_UNKNOWN_ENTITY")).toHaveLength(2);
  });

  it("非法 plan 记 INVALID_PLAN", () => {
    const result = normalizeFigurePlan({ ...plan, entities: [] });
    expect(result.diagnostics[0]!.code).toBe("FIGURE_INVALID_PLAN");
    expect(result.graph).toBeUndefined();
  });

  it("确定性：同输入同输出", () => {
    const a = normalizeFigurePlan(plan, { portResolver });
    const b = normalizeFigurePlan(plan, { portResolver });
    expect(a).toEqual(b);
  });
});

describe("validateFigureGraph", () => {
  it("校验节点、id、引用", () => {
    const graph: FigureGraph = {
      schemaVersion: "figure-graph/1",
      domain: "x",
      archetype: "schematic",
      nodes: [
        { id: "a", kind: "n" },
        { id: "a", kind: "n" },
      ],
      edges: [{ id: "e", from: { node: "a" }, to: { node: "ghost" }, kind: "wire" }],
      groups: [{ id: "g", nodes: ["a", "ghost"] }],
      constraints: [{ id: "c", kind: "distance", a: { node: "a" }, b: { node: "ghost" } }],
      annotations: [{ id: "an", target: { node: "ghost" }, text: "x" }],
    };
    const codes = validateFigureGraph(graph).map((d) => d.code);
    expect(codes).toContain("FIGURE_DUPLICATE_ID");
    expect(codes.filter((c) => c === "FIGURE_UNKNOWN_NODE").length).toBeGreaterThanOrEqual(4);
  });

  it("自环是 warning", () => {
    const graph: FigureGraph = {
      schemaVersion: "figure-graph/1",
      domain: "x",
      archetype: "schematic",
      nodes: [{ id: "a", kind: "n", ports: ["n"] }],
      edges: [{ id: "e", from: { node: "a", port: "n" }, to: { node: "a", port: "n" }, kind: "wire" }],
    };
    const issues = validateFigureGraph(graph);
    expect(issues.some((d) => d.code === "FIGURE_SELF_LOOP" && d.severity === "warning")).toBe(true);
  });
});
