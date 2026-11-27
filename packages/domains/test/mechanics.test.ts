import { describe, expect, it } from "vitest";
import type { FigurePlan } from "@aniany/contracts";
import { compileMechanicsFigure } from "../src/index";

function plan(overrides: Partial<FigurePlan> = {}): FigurePlan {
  return {
    schemaVersion: "figure-plan/1",
    domain: "mechanics",
    archetype: "schematic",
    entities: [
      { id: "body", role: "object", symbol: "block" },
      { id: "ground", role: "support", symbol: "ground" },
      { id: "gravity", role: "gravity", symbol: "forceArrow", label: "G", data: { magnitude: 1 } },
      { id: "normal", role: "normal", symbol: "forceArrow", label: "N", data: { magnitude: 0.9 } },
      { id: "friction", role: "friction", symbol: "forceArrow", label: "f", data: { magnitude: 0.6, rotate: 180 } },
    ],
    relations: [],
    ...overrides,
  };
}

const errors = (list: Array<{ severity: string }>) => list.filter((issue) => issue.severity === "error");

describe("力学 DomainPack：受力示意图", () => {
  it("水平地面三种力的方向与标签", () => {
    const compiled = compileMechanicsFigure(plan());
    expect(errors(compiled.diagnostics)).toEqual([]);
    const spec = compiled.spec!;
    const block = spec.symbols.find((symbol) => symbol.ref === "block")!;
    const ground = spec.symbols.find((symbol) => symbol.ref === "ground")!;
    expect(block).toMatchObject({ id: "body" });
    expect(ground).toMatchObject({ id: "ground" });
    // 方块底边贴着地面，不悬空（默认 40×40）。
    expect(block.at!.y + 20).toBeCloseTo(ground.at!.y);
    const forces = spec.symbols.filter((symbol) => symbol.ref === "forceArrow");
    expect(forces.map((force) => [force.id, force.rotate])).toEqual([
      ["gravity", 90],
      ["normal", 270],
      ["friction", 180],
    ]);
    expect(spec.labels?.map((label) => label.text)).toEqual(expect.arrayContaining(["G", "N", "f"]));
  });

  it("画布收紧到受力图内容", () => {
    const compiled = compileMechanicsFigure(plan());
    const spec = compiled.spec!;
    expect(spec.canvas.width).toBeLessThan(560);
    expect(spec.canvas.height).toBeLessThan(380);
    for (const label of spec.labels ?? []) {
      expect(label.at.x).toBeGreaterThanOrEqual(0);
      expect(label.at.y).toBeGreaterThanOrEqual(0);
      expect(label.at.y).toBeLessThan(spec.canvas.height);
    }
  });

  it("斜面支持力垂直，重力竖直", () => {
    const compiled = compileMechanicsFigure(plan({
      entities: [
        { id: "body", role: "object", symbol: "block" },
        { id: "incline", role: "support", symbol: "incline", data: { rotate: 30 } },
        { id: "gravity", role: "gravity", symbol: "forceArrow", label: "G" },
        { id: "normal", role: "normal", symbol: "forceArrow", label: "N" },
        { id: "friction", role: "friction", symbol: "forceArrow", label: "f", data: { rotate: 210 } },
      ],
    }));
    expect(errors(compiled.diagnostics)).toEqual([]);
    const spec = compiled.spec!;
    expect(spec.symbols.find((symbol) => symbol.ref === "block")).toMatchObject({ rotate: 30 });
    const forces = spec.symbols.filter((symbol) => symbol.ref === "forceArrow");
    expect(forces.map((force) => [force.id, force.rotate])).toEqual([
      ["gravity", 90],
      ["normal", 300],
      ["friction", 210],
    ]);
  });

  it("摩擦力方向约束在接触面内", () => {
    const compiled = compileMechanicsFigure(plan({
      entities: [
        { id: "body", role: "object", symbol: "block" },
        { id: "incline", role: "support", symbol: "incline", data: { rotate: 30 } },
        { id: "gravity", role: "gravity", symbol: "forceArrow", label: "G" },
        { id: "normal", role: "normal", symbol: "forceArrow", label: "N" },
        { id: "friction", role: "friction", symbol: "forceArrow", label: "f", data: { rotate: -30 } },
      ],
    }));
    expect(errors(compiled.diagnostics)).toEqual([]);
    const friction = compiled.spec!.symbols.find((symbol) => symbol.id === "friction")!;
    expect(friction.rotate).toBe(210);
  });

  it("多学科混合计划只保留力学实体，非力学符号给警告", () => {
    const mixed = compileMechanicsFigure(plan({
      entities: [
        ...plan().entities,
        { id: "battery", role: "battery", symbol: "battery" },
      ],
    }));
    expect(errors(mixed.diagnostics)).toEqual([]);
    expect(mixed.diagnostics.some((issue) => issue.code === "MECHANICS_UNKNOWN_SYMBOL")).toBe(true);
    expect(mixed.spec!.symbols.map((symbol) => symbol.ref)).not.toContain("battery");
  });

  it("结构不完整时不产出 spec", () => {
    const noBody = compileMechanicsFigure(plan({ entities: [{ id: "gravity", role: "gravity", symbol: "forceArrow" }] }));
    expect(noBody.spec).toBeUndefined();
    expect(noBody.diagnostics.map((issue) => issue.code)).toContain("MECHANICS_NO_BODY");

    const noForces = compileMechanicsFigure(plan({ entities: [{ id: "body", role: "object", symbol: "block" }] }));
    expect(noForces.spec).toBeUndefined();
    expect(noForces.diagnostics.map((issue) => issue.code)).toContain("MECHANICS_NO_FORCES");

    const unknown = compileMechanicsFigure(plan({ entities: [{ id: "body", role: "object", symbol: "spaceship" }] }));
    expect(unknown.spec).toBeUndefined();
    expect(unknown.diagnostics.map((issue) => issue.code)).toContain("MECHANICS_UNKNOWN_SYMBOL");

    const noAngle = compileMechanicsFigure(plan({
      entities: [
        { id: "body", role: "object", symbol: "block" },
        { id: "push", role: "applied", symbol: "forceArrow", label: "F" },
      ],
    }));
    expect(noAngle.spec).toBeUndefined();
    expect(noAngle.diagnostics.map((issue) => issue.code)).toContain("MECHANICS_FORCE_ANGLE");
  });
});
