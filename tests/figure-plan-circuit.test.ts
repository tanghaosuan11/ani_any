import { describe, expect, it } from "vitest";
import type { SceneDocument } from "@aniany/contracts";
import { circuitDiagramRecipe } from "@aniany/components";
import { compileCircuitFigure } from "@aniany/domains";
import { compileDocument } from "@aniany/engine";
import { planFigure } from "@aniany/authoring";
import { ScriptedChatModel } from "@aniany/models";

const llmPlan = {
  schemaVersion: "figure-plan/1",
  domain: "circuit",
  archetype: "schematic",
  entities: [
    { id: "b1", role: "battery", symbol: "battery" },
    { id: "r1", role: "resistor", symbol: "resistor" },
    { id: "l1", role: "lamp", symbol: "lamp" },
  ],
  relations: [
    { id: "w1", from: { entity: "b1", port: "b" }, to: { entity: "r1", port: "a" }, kind: "wire" },
    { id: "w2", from: { entity: "r1", port: "b" }, to: { entity: "l1", port: "b" }, kind: "wire" },
    { id: "w3", from: { entity: "l1", port: "a" }, to: { entity: "b1", port: "a" }, kind: "wire" },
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
    id: "doc-llm-circuit",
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

describe("LLM → FigurePlan → domain-circuit → playable", () => {
  it("脚本化模型也能跑通全链路", async () => {
    const model = new ScriptedChatModel("fake", () => llmPlan);
    const planned = await planFigure(model, {
      question: "画一个电池和电阻串联",
      domain: "circuit",
      portResolver: (symbol) => (symbol === "battery" || symbol === "resistor" || symbol === "lamp" ? ["a", "b"] : undefined),
    });
    expect(planned.diagnostics).toEqual([]);
    expect(planned.plan).toBeDefined();

    const circuit = compileCircuitFigure(planned.plan);
    expect(circuit.diagnostics).toEqual([]);

    const artifact = compileDocument(doc(circuit.spec as unknown as Record<string, unknown>), settings);
    expect(artifact.ok).toBe(true);
    expect(JSON.stringify(JSON.parse(artifact.playable))).toContain("s1:n-b1#w1");
  });
});
