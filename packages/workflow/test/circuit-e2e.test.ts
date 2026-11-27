import { describe, expect, it } from "vitest";
import type { CapabilitySnapshot, ComponentSnapshot, CompiledArtifact, FigurePlan, RunRequest } from "@aniany/contracts";
import { textRecipe } from "@aniany/contracts/testing";
import { circuitDiagramRecipe, circuitSymbols } from "@aniany/components";
import { circuitDomainPack } from "@aniany/domains";
import { ScriptedChatModel } from "@aniany/models";
import { InMemoryArtifactStore, InMemoryCacheStore, InMemoryRunStore, runPipeline } from "@aniany/pipeline";
import { createAuthoringWorkflow } from "../src/index";

const extraction = {
  concepts: [{ id: "c-circuit", term: "串联电路" }],
  claims: [
    {
      id: "claim-1",
      text: "电池、电阻、灯泡串联成一个回路",
      evidenceRefs: [],
      confidence: "high",
      verification: "verified",
      modality: "text",
    },
  ],
  relations: [],
  uncertainties: [],
  frame: {
    intent: "explain",
    domainPackId: "circuit",
    contentKind: "procedural",
    audience: { language: "zh", level: "middle" },
    depth: "standard",
    requiredCapabilities: [],
  },
};

const plan: FigurePlan = {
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

function components(): ComponentSnapshot {
  return {
    schemaVersion: "component-snapshot/1",
    id: "cs-circuit",
    targetProfile: "web",
    components: [textRecipe("text", { implements: ["visual.text"] }), circuitDiagramRecipe()],
    contentHash: "cs-circuit",
  };
}

function capabilities(): CapabilitySnapshot {
  return {
    schemaVersion: "capability-snapshot/1",
    id: "cap-circuit",
    targetProfile: "web",
    visual: [
      { id: "visual.text", kind: "visual", version: "1", summary: "文本", supports: [], refs: [], constraints: {}, platforms: ["web"] },
      { id: "visual.diagram.circuit", kind: "visual", version: "1", summary: "电路", supports: [], refs: [], constraints: {}, platforms: ["web"] },
    ],
    interaction: [],
    contentHash: "cap-circuit",
  };
}

describe("circuit 工作流（LLM FigurePlan → composition → playable）", () => {
  it("电路图从脚本产物进入 playable", async () => {
    const chat = new ScriptedChatModel("fake-chat", () => extraction);
    const figure = new ScriptedChatModel("fake-figure", () => plan);
    const comps = components();
    const { workflow } = createAuthoringWorkflow({ stagingMode: "legacy",
      chat,
      figureModel: figure,
      figureDomain: "circuit",
      figurePortResolver: (symbol) => {
        const def = circuitSymbols[symbol];
        return def ? Object.keys(def.pins) : undefined;
      },
      components: comps,
      capabilitySnapshot: capabilities(),
      domainPack: circuitDomainPack,
      compileSettings: {
        themePreset: "classroom",
        measurerProfile: "naive-text/1",
        layoutEngine: { id: "stack", version: "1" },
        components: comps,
        limits: { canvasWidth: 560, canvasHeight: 360 },
        viewport: { width: 1920, height: 1080 },
      },
    });

    const runtime = {
      store: new InMemoryArtifactStore(),
      runStore: new InMemoryRunStore(),
      cacheStore: new InMemoryCacheStore(),
    };
    const seed: RunRequest = { question: "画一个电池、电阻、灯泡串联的电路", language: "zh" };
    const result = await runPipeline(runtime, workflow, { seed });

    expect(result.manifest.status).toBe("completed");
    const compileRef = result.outputs["compile"]!;
    const compiled = (await runtime.store.read(compileRef)).payload as CompiledArtifact;
    expect(compiled.ok).toBe(true);

    const playable = JSON.stringify(JSON.parse(compiled.playable));
    expect(playable).toContain("#w1");
    expect(playable).toContain("#b1");
  });
});
