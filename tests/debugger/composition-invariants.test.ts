import { describe, expect, it } from "vitest";
import type {
  ContentModel,
  DirectionPlan,
  FigurePlanBundle,
  FlowPlanBundle,
  SceneRepresentation,
  ScenarioBundle,
} from "@aniany/contracts";
import { validateComposition } from "@aniany/debug-core";

function beat(
  id: string,
  stepRef: string,
  patch: { reference?: boolean; material?: boolean } = {}
): DirectionPlan["scenes"][number]["beats"][number] {
  return {
    id,
    contentStepRef: stepRef,
    semanticRefs: [],
    narration: { text: id, sentences: [id], claimRefs: [], semanticRefs: [] },
    visual: {
      requiredCapabilities: ["visual.text"],
      preferredCapabilities: [],
      emphasisRefs: [],
      ...(patch.reference ? { reference: true } : {}),
      ...(patch.material ? { focus: "material" as const } : {}),
    },
    interactionIntents: [],
  };
}

function direction(patch: Partial<DirectionPlan> = {}): DirectionPlan {
  return {
    schemaVersion: "direction-plan/1",
    id: "dp",
    contentModelRef: "cm",
    scenes: [
      { id: "scene-1", role: "develop", beats: [beat("b1", "s1")] },
      { id: "scene-2", role: "summarize", beats: [beat("b2", "s2")] },
    ],
    diagnostics: [],
    ...patch,
  };
}

function content(): ContentModel {
  return {
    schemaVersion: "content-model/1",
    id: "cm",
    kind: "narrative",
    frame: { intent: "explain", contentKind: "narrative", audience: { language: "zh" }, depth: "standard", requiredCapabilities: [] },
    sourceRefs: [],
    entities: [],
    claims: [],
    relations: [],
    steps: [{ id: "s1" }, { id: "s2" }],
    sections: [],
    assumptions: [],
    uncertainties: [],
  };
}

function scene(): SceneRepresentation {
  return {
    schemaVersion: "scene-representation/2",
    id: "sr",
    directionPlanRef: "dp",
    contentModelRef: "cm",
    document: {
      schemaVersion: "2.0",
      id: "doc",
      language: "zh",
      theme: { id: "classroom" },
      assets: [],
      scenes: [
        {
          id: "scene-1",
          layout: {},
          nodes: [{ id: "n1", componentType: "text", beatId: "b1", props: {} }],
          beats: [{ id: "b1", narration: { text: "b1" } }],
        },
      ],
    },
    nodeBindings: [{ nodeId: "n1", semanticRef: "s1", beatId: "b1" }],
    beatBindings: [{ beatId: "b1", teachingStepRef: "s1" }],
    interactionBindings: [],
    compositionReport: { capabilityGaps: [], selectionNotes: [] },
  };
}

function flow(patch: Partial<FlowPlanBundle> = {}): FlowPlanBundle {
  return {
    schemaVersion: "flow-plan/1",
    id: "flow",
    chart: {
      nodes: [
        { id: "f1", kind: "given", text: "已知", stepRef: "s1" },
        { id: "f2", kind: "result", text: "结果", stepRef: "s2" },
      ],
      edges: [{ id: "e1", from: "f1", to: "f2" }],
    },
    ...patch,
  };
}

function scenario(): ScenarioBundle {
  return {
    schemaVersion: "scenario-bundle/1",
    id: "sc",
    panels: [
      {
        stepRef: "s1",
        visual: { columns: [{ id: "c", entities: ["e"] }], entities: [{ id: "e", kind: "person", label: "人" }] },
        reveal: [["e"]],
      },
    ],
  };
}

function figure(): FigurePlanBundle {
  return {
    schemaVersion: "figure-plan-bundle/1",
    id: "fig",
    domain: "test",
    plans: [
      {
        beatId: "b1",
        plan: {
          schemaVersion: "figure-plan/1",
          domain: "test",
          archetype: "schematic",
          entities: [{ id: "e1", label: "甲" }, { id: "e2", label: "乙" }],
          relations: [{ id: "r", from: { entity: "e1" }, to: { entity: "e2" }, kind: "link" }],
        },
      },
    ],
  };
}

describe("Composition 绑定不变量", () => {
  it("引用完整时无诊断", () => {
    expect(validateComposition({ direction: direction(), contentModel: content(), scene: scene(), flow: flow(), scenario: scenario(), figure: figure() })).toEqual([]);
  });

  it("Flow 缺 Step 与未知边报 error", () => {
    const bad = flow({
      chart: {
        nodes: [{ id: "f1", kind: "given", text: "已知", stepRef: "missing" }],
        edges: [{ id: "e1", from: "f1", to: "missing" }],
      },
    });
    const codes = validateComposition({ direction: direction(), flow: bad }).map((item) => item.code);
    expect(codes).toEqual(expect.arrayContaining(["FLOW_STEP_MISSING", "FLOW_EDGE_UNKNOWN"]));
  });

  it("Step 跨 Scene 与材质/参考冲突报警", () => {
    const plan = direction({
      scenes: [
        { id: "scene-1", role: "develop", beats: [beat("b1", "s1", { reference: true }), beat("b3", "s3", { material: true })] },
        { id: "scene-2", role: "summarize", beats: [beat("b2", "s1")] },
      ],
    });
    const codes = validateComposition({ direction: plan }).map((item) => item.code);
    expect(codes).toEqual(expect.arrayContaining(["STEP_SPANS_SCENES", "REFERENCE_MATERIAL_CONFLICT"]));
  });

  it("场景绑定与交互绑定检查", () => {
    const rep = scene();
    rep.nodeBindings = [{ nodeId: "n1", semanticRef: "s1", beatId: "missing" }];
    rep.interactionBindings = [{ interactionId: "missing" }];
    const codes = validateComposition({ direction: direction(), contentModel: content(), scene: rep }).map((item) => item.code);
    expect(codes).toEqual(expect.arrayContaining(["NODE_BINDING_BEAT_MISSING", "INTERACTION_BINDING_MISSING"]));
  });

  it("Figure 绑定不存在的 Beat 报 error", () => {
    const bundle = figure();
    bundle.plans[0]!.beatId = "missing";
    const codes = validateComposition({ direction: direction(), figure: bundle }).map((item) => item.code);
    expect(codes).toContain("FIGURE_BEAT_MISSING");
  });
});
