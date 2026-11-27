import { describe, expect, it } from "vitest";
import type { DiagramSpec, SceneDocument } from "@aniany/contracts";
import { circuitDiagramRecipe, circuitSymbols, figureToDiagramSpec } from "@aniany/components";
import { compileDocument } from "@aniany/engine";
import { layoutFigure, normalizeFigurePlan } from "@aniany/figures";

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
  layout: { mode: "grid" as const, columns: 2 },
};

function spec(): DiagramSpec {
  const normalized = normalizeFigurePlan(plan, {
    portResolver: (symbol) => Object.keys(circuitSymbols[symbol]?.pins ?? {}),
  });
  expect(normalized.diagnostics).toEqual([]);
  expect(normalized.graph).toBeDefined();

  const layout = layoutFigure(normalized.graph!, {
    mode: "grid",
    symbols: (symbol) => {
      const def = circuitSymbols[symbol];
      return def ? { bounds: def.bounds, pins: def.pins, ...(def.pivot ? { pivot: def.pivot } : {}) } : undefined;
    },
  });
  expect(layout.diagnostics).toEqual([]);

  const { spec: diagram, diagnostics } = figureToDiagramSpec(normalized.graph!, layout);
  expect(diagnostics).toEqual([]);
  return diagram;
}

function doc(diagram: DiagramSpec): SceneDocument {
  return {
    schemaVersion: "2.0",
    id: "doc-figure-pipeline",
    language: "zh",
    theme: { id: "classroom" },
    assets: [],
    scenes: [
      {
        id: "s1",
        layout: { template: "center" },
        nodes: [{ id: "n-b1", componentType: "diagram", props: diagram }],
        beats: [{ id: "b1", narration: { text: "电路示意图" }, timeline: [] }],
      },
    ],
  };
}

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

describe("FigurePlan → FigureGraph → Layout → DiagramSpec → playable", () => {
  it("端到端可编译，且确定性", () => {
    const diagram = spec();
    const a = compileDocument(doc(diagram), settings);
    const b = compileDocument(doc(diagram), settings);
    expect(a.ok).toBe(true);
    expect(a.artifactHash).toBe(b.artifactHash);

    const playable = JSON.parse(a.playable) as { scene: { root: unknown } };
    expect(JSON.stringify(playable.scene.root)).toContain("s1:n-b1#b1");
    expect(JSON.stringify(playable.scene.root)).toContain("s1:n-b1#w1");
  });
});
