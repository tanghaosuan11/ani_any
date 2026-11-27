import { describe, expect, it } from "vitest";
import type { FigurePlan, FigurePlanBundle, FlowPlanBundle, ScenarioBundle, VisualCatalog } from "@aniany/contracts";
import { createVisualArtifacts } from "../src/visual-artifacts";

const plan: FigurePlan = {
  schemaVersion: "figure-plan/1",
  domain: "circuit",
  archetype: "schematic",
  entities: [{ id: "b1", role: "battery", symbol: "battery" }],
  relations: [],
};

const figurePlans: FigurePlanBundle = {
  schemaVersion: "figure-plan-bundle/1",
  id: "fpb",
  domain: "circuit",
  plans: [{ plan }],
};

const catalog: VisualCatalog = {
  entries: [
    { capability: "visual.text", slot: "beat.primary" },
    { capability: "visual.diagram.circuit", slot: "beat.primary", source: "plan", artifactDomain: "circuit" },
    { capability: "visual.scenario", slot: "step.overlay", source: "plan" },
    { capability: "visual.flow", slot: "scene.main", source: "plan" },
  ],
};

describe("可选画面产物：统一视图", () => {
  it("按 domain 映射取图，整题图用一次", () => {
    const artifacts = createVisualArtifacts({ figurePlans }, catalog);
    expect(artifacts.figurePlan("b1", "visual.diagram.circuit")).toBe(plan);
    expect(artifacts.figurePlan("b2", "visual.diagram.circuit")).toBeUndefined();
    const wrong = createVisualArtifacts({ figurePlans }, catalog);
    expect(wrong.figurePlan("b1", "visual.diagram.mechanics")).toBeUndefined();
    // 没有目录映射时不筛选，有就用。
    const legacy = createVisualArtifacts({ figurePlans });
    expect(legacy.figurePlan("b1", "visual.diagram.circuit")).toBe(plan);
  });

  it("scenario/flow 统一成能力与槽位", () => {
    const scenarios: ScenarioBundle = {
      schemaVersion: "scenario-bundle/1",
      id: "sb",
      panels: [{ stepRef: "s1", visual: { columns: [{ id: "c", entities: ["e"] }], entities: [{ id: "e", kind: "person", label: "甲" }] }, reveal: [["e"]] }],
    };
    const flowPlan: FlowPlanBundle = {
      schemaVersion: "flow-plan/1",
      id: "fp",
      chart: {
        nodes: [
          { id: "g", kind: "given", text: "已知", stepRef: "s1" },
          { id: "r", kind: "result", text: "答案", stepRef: "s1" },
        ],
        edges: [{ id: "e", from: "g", to: "r" }],
      },
    };
    const artifacts = createVisualArtifacts({ figurePlans, scenarios, flowPlan }, catalog);
    expect(artifacts.scenarioPanel("s1")?.visual.entities[0]?.label).toBe("甲");
    expect(artifacts.flowChart()?.nodes).toHaveLength(2);
    expect(artifacts.entries().map((entry) => [entry.capability, entry.slot, entry.scope])).toEqual([
      ["visual.diagram.circuit", "beat.primary", "lesson"],
      ["visual.scenario", "step.overlay", "step"],
      ["visual.flow", "scene.main", "lesson"],
    ]);
  });
});

describe("可选画面产物：多学科族同课", () => {
  const mechanicsPlan: FigurePlan = {
    schemaVersion: "figure-plan/1",
    domain: "mechanics",
    archetype: "schematic",
    entities: [{ id: "body", role: "object", symbol: "block" }],
    relations: [],
  };
  const multi: FigurePlanBundle = {
    schemaVersion: "figure-plan-bundle/1",
    id: "multi",
    domain: "multi",
    plans: [
      { plan, domain: "circuit", capability: "visual.diagram.circuit" },
      { plan: mechanicsPlan, domain: "mechanics", capability: "visual.diagram.mechanics" },
    ],
  };

  it("按能力各取各的计划，互不占用", () => {
    const artifacts = createVisualArtifacts({ figurePlans: multi }, catalog);
    expect(artifacts.figurePlan("b1", "visual.diagram.circuit")).toBe(plan);
    expect(artifacts.figurePlan("b1", "visual.diagram.mechanics")).toBe(mechanicsPlan);
    expect(artifacts.figurePlan("b2", "visual.diagram.circuit")).toBeUndefined();
    expect(artifacts.figurePlan("b2", "visual.diagram.mechanics")).toBeUndefined();
  });

  it("统一视图保留每张图自己的能力", () => {
    const artifacts = createVisualArtifacts({ figurePlans: multi }, catalog);
    expect(artifacts.entries().map((entry) => entry.capability)).toEqual([
      "visual.diagram.circuit",
      "visual.diagram.mechanics",
    ]);
  });
});
