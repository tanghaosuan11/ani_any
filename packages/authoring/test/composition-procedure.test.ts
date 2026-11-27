import { describe, expect, it } from "vitest";
import type { ComponentSnapshot, ContentModel, DirectionPlan, FlowPlanBundle } from "@aniany/contracts";
import { procedureSceneIds, procedureStepNodes } from "../src/composition-procedure";

const components = {
  schemaVersion: "component-snapshot/1",
  id: "cs-test",
  targetProfile: "web",
  contentHash: "h",
  components: [
    {
      type: "procedure-step",
      version: "1",
      propsSchema: { parse: (value: unknown) => value },
      measurementCapability: "measure.text",
      rendererCapabilities: ["renderer.web"],
      semanticCategory: "procedure-step",
      implements: ["visual.procedure-step"],
      expand: () => ({ kind: "group", children: [] }),
    },
  ],
} as unknown as ComponentSnapshot;

const chart = {
  nodes: [
    { id: "g", kind: "given", text: "准备", stepRef: "s1" },
    { id: "p", kind: "step", text: "出牌", stepRef: "s2" },
    { id: "x", kind: "wrong", text: "易错", stepRef: "s2" },
    { id: "r", kind: "result", text: "结束", stepRef: "s3" },
  ],
  edges: [
    { id: "e1", from: "g", to: "p" },
    { id: "e2", from: "p", to: "x" },
    { id: "e3", from: "p", to: "r" },
  ],
};

const flowPlan = { schemaVersion: "flow-plan/1", id: "fp", chart } as unknown as FlowPlanBundle;

const content = {
  kind: "procedural",
  steps: [
    { id: "s1", kind: "given", description: "准备牌组" },
    { id: "s2", kind: "reason", description: "打出同色牌" },
    { id: "s3", kind: "conclusion", description: "先出完获胜" },
  ],
  plots: [],
  geometry: [],
  material: [],
  entities: [],
  claims: [],
  relations: [],
  assumptions: [],
  uncertainties: [],
} as unknown as ContentModel;

const direction = {
  scenes: [
    {
      id: "scene-1",
      beats: [
        { id: "b1", contentStepRef: "s1", visual: { requiredCapabilities: [], preferredCapabilities: [], emphasisRefs: [] }, interactionIntents: [] },
        { id: "b2", contentStepRef: "s2", visual: { requiredCapabilities: [], preferredCapabilities: [], emphasisRefs: [] }, interactionIntents: [] },
        { id: "b3", contentStepRef: "s3", visual: { requiredCapabilities: [], preferredCapabilities: [], emphasisRefs: [] }, interactionIntents: [] },
      ],
    },
  ],
} as unknown as DirectionPlan;

describe("流程课分层组装", () => {
  it("符合条件的幕走步骤卡", () => {
    const scenes = procedureSceneIds(direction, content, flowPlan, components);
    expect(scenes.has("scene-1")).toBe(true);
  });

  it("步骤卡按主线节点编号，跳过易错节点", () => {
    const nodes = procedureStepNodes(direction.scenes[0]!, content, flowPlan, "procedure-step");
    expect([...nodes.keys()]).toEqual(["b1", "b2", "b3"]);
    expect(nodes.get("b2")!.props).toMatchObject({ title: "出牌", detail: "打出同色牌", kind: "step", index: 2, total: 3 });
  });

  it("参考幕保持原路径", () => {
    const withReference = structuredClone(direction) as DirectionPlan;
    withReference.scenes[0]!.beats[0]!.visual.reference = true;
    expect(procedureSceneIds(withReference, content, flowPlan, components).size).toBe(0);
  });

  it("选择交互幕保持原路径", () => {
    const withInteraction = structuredClone(direction) as DirectionPlan;
    withInteraction.scenes[0]!.beats[0]!.interactionIntents.push({
      id: "i1",
      beatRef: "b1",
      purpose: "check-understanding",
      learnerAction: "choose",
      targetRefs: [],
      requiredCapabilities: ["interaction.choice"],
    });
    expect(procedureSceneIds(withInteraction, content, flowPlan, components).size).toBe(0);
  });

  it("滑块交互幕保持原路径", () => {
    const withInteraction = structuredClone(direction) as DirectionPlan;
    withInteraction.scenes[0]!.beats[0]!.interactionIntents.push({
      id: "i1",
      beatRef: "b1",
      purpose: "explore",
      learnerAction: "drag",
      targetRefs: [],
      requiredCapabilities: ["interaction.slider"],
    });
    expect(procedureSceneIds(withInteraction, content, flowPlan, components).size).toBe(0);
  });

  it("填答交互不阻止分层", () => {
    const withInteraction = structuredClone(direction) as DirectionPlan;
    withInteraction.scenes[0]!.beats[0]!.interactionIntents.push({
      id: "i1",
      beatRef: "b1",
      purpose: "check-understanding",
      learnerAction: "input",
      targetRefs: [],
      requiredCapabilities: ["interaction.fill"],
    });
    expect(procedureSceneIds(withInteraction, content, flowPlan, components).size).toBe(1);
  });

  it("配对交互不阻止分层", () => {
    const withInteraction = structuredClone(direction) as DirectionPlan;
    withInteraction.scenes[0]!.beats[0]!.interactionIntents.push({
      id: "i1",
      beatRef: "b1",
      purpose: "guided-practice",
      learnerAction: "choose",
      targetRefs: [],
      requiredCapabilities: ["interaction.match"],
    });
    expect(procedureSceneIds(withInteraction, content, flowPlan, components).size).toBe(1);
  });

  it("详情与旁白相同时不重复上屏", () => {
    const withNarration = structuredClone(direction) as DirectionPlan;
    withNarration.scenes[0]!.beats[1]!.narration = { text: "打出同色牌", sentences: [], claimRefs: [], semanticRefs: [] };
    const nodes = procedureStepNodes(withNarration.scenes[0]!, content, flowPlan, "procedure-step");
    expect(nodes.get("b2")!.props).not.toHaveProperty("detail");
  });

  it("非操作流程不进入分层", () => {
    expect(procedureSceneIds(direction, { ...content, kind: "computed" } as ContentModel, flowPlan, components).size).toBe(0);
  });
});

describe("流程图缺节点", () => {
  const fallbackContent = {
    ...content,
    steps: [
      { id: "s1", kind: "reason", description: "准备：先洗牌。" },
      { id: "s2", kind: "reason", description: "发牌：每人七张。" },
      { id: "s3", kind: "conclusion", description: "先出完者胜。" },
    ],
  } as ContentModel;
  const fallbackFlow = { schemaVersion: "flow-plan/1", id: "fp", chart: { nodes: [chart.nodes[0]], edges: [] } } as unknown as FlowPlanBundle;

  it("用步骤事实补卡并保持进度", () => {
    const nodes = procedureStepNodes(direction.scenes[0]!, fallbackContent, fallbackFlow, "procedure-step");
    expect(nodes.get("b1")!.props).toMatchObject({ title: "准备", index: 1, total: 2 });
    expect(nodes.get("b2")!.props).toMatchObject({ title: "发牌", detail: "每人七张", index: 2, total: 2, kind: "step" });
    expect(nodes.has("b3")).toBe(false);
  });
});
