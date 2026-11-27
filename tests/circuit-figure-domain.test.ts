import { describe, expect, it } from "vitest";
import type { SceneDocument } from "@aniany/contracts";
import { circuitDiagramRecipe } from "@aniany/components";
import { compileCircuitFigure } from "@aniany/domains";
import { compileDocument } from "@aniany/engine";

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

const settings = {
  themePreset: "classroom",
  measurerProfile: "naive-text/1",
  layoutEngine: { id: "stack", version: "1" },
  components: {
    schemaVersion: "component-snapshot/1",
    id: "cs",
    targetProfile: "web",
    components: [circuitDiagramRecipe()],
    contentHash: "h",
  },
  limits: { canvasWidth: 560, canvasHeight: 360 },
  viewport: { width: 800, height: 600 },
};

function doc(props: Record<string, unknown>): SceneDocument {
  return {
    schemaVersion: "2.0",
    id: "doc-circuit-domain",
    language: "zh",
    theme: { id: "classroom" },
    assets: [],
    scenes: [
      {
        id: "s1",
        layout: { template: "center" },
        nodes: [{ id: "n-b1", componentType: "diagram", props }],
        beats: [{ id: "b1", narration: { text: "电路示意图" }, timeline: [] }],
      },
    ],
  };
}

describe("domain-circuit 端到端", () => {
  it("多学科混合计划只保留电路实体", () => {
    const mixed = {
      ...plan,
      entities: [
        ...plan.entities,
        { id: "block", role: "object", symbol: "block" },
        { id: "force", role: "gravity", symbol: "forceArrow" },
      ],
      relations: [...plan.relations, { id: "x", from: { entity: "force" }, to: { entity: "block" }, kind: "relation" as const }],
      interactions: [{ id: "i-block", target: "block", trigger: "click" as const, effect: "reveal" as const }],
    };
    const compiled = compileCircuitFigure(mixed);
    expect(compiled.diagnostics.filter((issue) => issue.severity === "error")).toEqual([]);
    expect(compiled.spec!.symbols.map((symbol) => symbol.ref)).toEqual(["battery", "resistor", "lamp"]);
  });

  it("电路图从计划编译到 playable", () => {
    const compiled = compileCircuitFigure(plan);
    expect(compiled.diagnostics).toEqual([]);

    const a = compileDocument(doc(compiled.spec as unknown as Record<string, unknown>), settings);
    const b = compileDocument(doc(compiled.spec as unknown as Record<string, unknown>), settings);
    expect(a.ok).toBe(true);
    expect(a.artifactHash).toBe(b.artifactHash);

    const playable = JSON.stringify(JSON.parse(a.playable));
    expect(playable).toContain("s1:n-b1#b1");
    expect(playable).toContain("s1:n-b1#w1");
  });
});
