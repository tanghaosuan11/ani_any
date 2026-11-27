import { describe, expect, it } from "vitest";
import { FigureGraphSchema, FigurePlanSchema } from "../src/index";

const plan = {
  schemaVersion: "figure-plan/1" as const,
  domain: "circuit",
  archetype: "schematic" as const,
  entities: [
    { id: "b1", role: "battery", symbol: "battery" },
    { id: "r1", role: "resistor", symbol: "resistor" },
  ],
  relations: [
    { id: "w1", from: { entity: "b1", port: "b" }, to: { entity: "r1", port: "a" }, kind: "wire" as const },
  ],
  layout: { mode: "rail" as const, direction: "horizontal" as const },
};

describe("FigurePlan / FigureGraph 合同", () => {
  it("relations 缺省为空", () => {
    const parsed = FigurePlanSchema.parse(plan);
    expect(parsed.entities).toHaveLength(2);
    expect(parsed.relations).toHaveLength(1);

    const withoutRelations = FigurePlanSchema.parse({ ...plan, relations: undefined });
    expect(withoutRelations.relations).toEqual([]);
  });

  it("拒绝非法 archetype", () => {
    expect(FigurePlanSchema.safeParse({ ...plan, archetype: "unknown" }).success).toBe(false);
    expect(
      FigurePlanSchema.safeParse({
        ...plan,
        relations: [{ id: "x", from: { entity: "b1" }, to: { entity: "r1" }, kind: "spring" }],
      }).success
    ).toBe(false);
  });

  it("FigurePlan 不保留坐标", () => {
    const parsed = FigurePlanSchema.parse({
      ...plan,
      entities: [{ id: "b1", symbol: "battery", at: { x: 10, y: 20 } }],
    });
    expect((parsed.entities[0] as Record<string, unknown>).at).toBeUndefined();
  });

  it("edges 缺省为空数组", () => {
    const graph = FigureGraphSchema.parse({
      schemaVersion: "figure-graph/1",
      domain: "circuit",
      archetype: "schematic",
      nodes: [{ id: "b1", kind: "component", symbol: "battery", ports: ["a", "b"] }],
    });
    expect(graph.nodes).toHaveLength(1);
    expect(graph.edges).toEqual([]);
  });

  it("只接受 distance 约束", () => {
    const base = {
      schemaVersion: "figure-graph/1" as const,
      domain: "mechanics",
      archetype: "schematic" as const,
      nodes: [{ id: "a", kind: "joint", ports: ["n"] }],
    };
    expect(
      FigureGraphSchema.safeParse({
        ...base,
        constraints: [{ id: "d", kind: "distance", a: { node: "a", port: "n" }, b: { node: "a" } }],
      }).success
    ).toBe(true);
    expect(
      FigureGraphSchema.safeParse({ ...base, constraints: [{ id: "x", kind: "spring", a: { node: "a" }, b: { node: "a" } }] }).success
    ).toBe(false);
  });
});
