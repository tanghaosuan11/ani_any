import { describe, expect, it } from "vitest";
import { compileCircuitFigure, circuitComposeProps, circuitRailLayout } from "../src/index";

const plan = {
  schemaVersion: "figure-plan/1" as const,
  domain: "circuit",
  archetype: "schematic" as const,
  entities: [
    { id: "b1", role: "battery", symbol: "battery" },
    { id: "r1", role: "resistor", symbol: "resistor" },
    { id: "l1", role: "lamp", symbol: "lamp" },
  ],
  relations: [
    { id: "w1", from: { entity: "b1", port: "b" }, to: { entity: "r1", port: "a" }, kind: "wire" as const },
    { id: "w2", from: { entity: "r1", port: "b" }, to: { entity: "l1", port: "b" }, kind: "wire" as const },
    { id: "w3", from: { entity: "l1", port: "a" }, to: { entity: "b1", port: "a" }, kind: "wire" as const },
  ],
};

describe("circuitRailLayout", () => {
  it("简单回路 → 矩形 rail，位置确定", () => {
    const a = compileCircuitFigure(plan);
    const b = compileCircuitFigure(plan);
    expect(a.diagnostics).toEqual([]);
    expect(b.layout).toEqual(a.layout);
    expect(a.spec.symbols).toHaveLength(3);
    expect(a.spec.connectors).toHaveLength(3);
    const positions = a.spec.symbols.map((s) => `${s.at.x},${s.at.y}`);
    expect(new Set(positions).size).toBe(3);
    expect(a.layout!.canvas.width).toBeGreaterThan(0);
  });

  it("两节点双导线 → 2-环 rail（左右排列）", () => {
    const two = {
      ...plan,
      entities: [
        { id: "b1", role: "battery", symbol: "battery" },
        { id: "r1", role: "resistor", symbol: "resistor" },
      ],
      relations: [
        { id: "w1", from: { entity: "b1", port: "b" }, to: { entity: "r1", port: "a" }, kind: "wire" as const },
        { id: "w2", from: { entity: "r1", port: "b" }, to: { entity: "b1", port: "a" }, kind: "wire" as const },
      ],
    };
    const result = compileCircuitFigure(two);
    expect(result.diagnostics.some((d) => d.code === "CIRCUIT_LAYOUT_FALLBACK")).toBe(false);
    expect(result.spec.symbols).toHaveLength(2);
    const [a, b] = result.spec.symbols;
    expect(a!.at.y).toBe(b!.at.y);
    expect(a!.at.x).not.toBe(b!.at.x);
  });

  it("非简单回路 → 分支分层布局（不再回退 grid）", () => {
    const branch = {
      ...plan,
      entities: [...plan.entities, { id: "r2", role: "resistor", symbol: "resistor" }],
      relations: [
        ...plan.relations,
        { id: "w4", from: { entity: "r1", port: "a" }, to: { entity: "r2", port: "b" }, kind: "wire" as const },
      ],
    };
    const result = compileCircuitFigure(branch);
    expect(result.diagnostics.some((d) => d.code === "CIRCUIT_LAYOUT_BRANCH" && d.severity === "warning")).toBe(true);
    expect(result.diagnostics.some((d) => d.code === "CIRCUIT_LAYOUT_FALLBACK")).toBe(false);
    expect(result.spec.symbols).toHaveLength(4);
  });

  it("合法 plan 返回 spec，非法返回空", () => {
    expect(circuitComposeProps(plan)).toMatchObject({ canvas: expect.any(Object), symbols: expect.any(Array) });
    expect(circuitComposeProps({ ...plan, entities: [] })).toBeUndefined();
  });

  it("策略 id 稳定", () => {
    expect(circuitRailLayout.id).toBe("circuit.layout.rail/1");
  });
});
