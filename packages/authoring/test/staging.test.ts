import { describe, expect, it } from "vitest";
import type { ComponentRecipe, ComponentSnapshot, ContentModel, FigureMaterialBundle, FlowMaterial, LessonBeat, LessonScript, ScenarioMaterial, SceneRepresentation, VisualEnvironment } from "@aniany/contracts";
import { SceneRepresentationSchema } from "@aniany/contracts";
import { textRecipe } from "@aniany/contracts/testing";
import { generalDomainPack } from "@aniany/domains";
import { goldenCases } from "../../../tests/fixtures/golden";
import { planLessonScript } from "../src/lesson-script";
import { planStaging, type StagingPlan } from "../src/staging-plan";
import { DEFAULT_VISUAL_GRAMMARS } from "../src/visual-environment";
import { bindStagingPlan, defineStagingStage } from "../src/staging";

const contentModel = goldenCases[0]!.contentModel;
const lessonScript = planLessonScript({ contentModel });

function choiceContentModel(): ContentModel {
  return {
    schemaVersion: "content-model/1",
    id: "cm-choice",
    kind: "procedural",
    frame: {
      intent: "solve",
      contentKind: "procedural",
      audience: { language: "zh" },
      depth: "standard",
      requiredCapabilities: [],
    },
    sourceRefs: [],
    entities: [],
    claims: [],
    relations: [],
    material: [
      { id: "stem", kind: "stem", text: "甲将债权转让给丙，未通知乙。" },
      { id: "opt-A", kind: "option", label: "A", text: "丙可以要求乙付款" },
      { id: "opt-B", kind: "option", label: "B", text: "乙向甲付款仍然有效" },
    ],
    steps: [
      { id: "s-stem", kind: "given", description: "读题干", verdict: "key", refs: [{ spanId: "stem", start: 0, end: 4, exact: true }] },
      { id: "s-a", kind: "assessment", description: "A 错", verdict: "incorrect", refs: [{ spanId: "opt-A", start: 0, end: 8, exact: true }] },
      { id: "s-b", kind: "assessment", description: "B 对", verdict: "correct", refs: [{ spanId: "opt-B", start: 0, end: 9, exact: true }] },
      { id: "s-conclusion", kind: "conclusion", description: "所以选 B" },
    ],
    assumptions: [],
    uncertainties: [],
  };
}

const components: ComponentSnapshot = {
  schemaVersion: "component-snapshot/1",
  id: "cs-bind",
  targetProfile: "web",
  components: [
    textRecipe("equation", { implements: ["visual.equation.transform"] }),
    textRecipe("text", { implements: ["visual.text"] }),
    textRecipe("flowchart", { implements: ["visual.flow"] }),
    textRecipe("scenario", { implements: ["visual.scenario"] }),
    textRecipe("diagram", { implements: ["visual.diagram.circuit"] }),
    textRecipe("fill-input", { implements: ["interaction.fill"] }),
    textRecipe("board", { implements: ["visual.board"] }),
    textRecipe("annotation", { implements: ["visual.annotation"] }),
    textRecipe("choice", { implements: ["interaction.choice"] }),
    textRecipe("reference-card", { implements: ["visual.reference"] }),
    textRecipe("compare", { implements: ["visual.compare"] }),
    textRecipe("timeline", { implements: ["visual.timeline"] }),
    textRecipe("plot", { implements: ["visual.plot"] }),
    textRecipe("objects", { implements: ["visual.objects"] }),
    textRecipe("entry", { implements: ["visual.entry"] }),
  ],
  contentHash: "hash",
};

const environment: VisualEnvironment = {
  version: "visual-environment/1",
  targetProfile: "web",
  capabilities: [],
  interactions: [],
  grammars: DEFAULT_VISUAL_GRAMMARS.map((grammar) => ({ ...grammar, available: true })),
};

function bind() {
  const plan = planStaging({ lessonScript, contentModel, environment });
  return bindStagingPlan({ plan, lessonScript, contentModel, components });
}

const flowMaterial: FlowMaterial = {
  schemaVersion: "flow-plan/2",
  id: "fm-1",
  chart: {
    mode: "solve",
    nodes: [
      { id: "g", kind: "given", text: "已知", stepRef: "s1", beatRef: "beat-s1" },
      { id: "t", kind: "step", text: "移项", stepRef: "s2", beatRef: "beat-s2" },
      { id: "w", kind: "wrong", text: "易错", detail: "错因", stepRef: "s2" },
      { id: "r", kind: "result", text: "结论", stepRef: "s4", beatRef: "beat-s4" },
    ],
    edges: [
      { id: "e1", from: "g", to: "t", label: "推导" },
      { id: "e2", from: "t", to: "w" },
      { id: "e3", from: "t", to: "r" },
    ],
    mainPath: ["g", "t", "r"],
  },
};

const scenarioMaterial: ScenarioMaterial = {
  schemaVersion: "scenario-bundle/2",
  id: "sm-1",
  panels: [],
  canvases: [
    {
      id: "cv-1",
      visual: {
        groups: [{ id: "c1", title: "当事人", entityRefs: ["jia"] }],
        entities: [
          { id: "jia", kind: "person", label: "甲", status: "positive" },
          { id: "yi", kind: "person", label: "乙", status: "warning" },
        ],
        relations: [{ id: "r1", from: "jia", to: "yi", label: "通知", blocked: true }],
      },
      steps: [
        { stepRef: "s1", addedRefs: ["jia"] },
        { stepRef: "s2", addedRefs: ["yi", "r1"] },
      ],
    },
  ],
};

const figureMaterial: FigureMaterialBundle = {
  schemaVersion: "figure-plan-bundle/2",
  id: "fm-1",
  domain: "circuit",
  plans: [
    {
      domain: "circuit",
      plan: {
        entities: [
          { id: "b1", symbol: "battery", label: "电池" },
          { id: "r1", symbol: "resistor", label: "电阻" },
        ],
        relations: [{ id: "e1", from: { entity: "b1" }, to: { entity: "r1" }, kind: "wire" }],
      },
    },
  ],
};

describe("StagingPlan 绑定", () => {
  it("把推导 Beat 绑成方程节点与 Beat", () => {
    const { output } = bind();
    expect(SceneRepresentationSchema.safeParse(output).success).toBe(true);
    expect(output.directionPlanRef).toBe(lessonScript.id);
    const scene = output.document.scenes[0]!;
    expect(scene.layout.template).toBe("derivation");
    const contentNodes = scene.nodes.filter((node) => node.layoutIntent?.region !== "title");
    expect(contentNodes).toHaveLength(lessonScript.beats.length);
    expect(contentNodes.every((node) => node.componentType === "equation")).toBe(true);
    expect(scene.nodes.some((node) => node.layoutIntent?.region === "title")).toBe(true);
    expect(scene.beats.map((beat) => beat.id)).toEqual(lessonScript.beats.map((beat) => beat.id));
    expect(output.beatBindings.map((binding) => binding.teachingStepRef)).toEqual(lessonScript.beats.map((beat) => beat.stepRef));
    expect(output.stagingReport?.decisions[0]?.chosen.grammar).toBe("derivation");
    expect(output.stagingReport?.diagnostics).toBeDefined();
  });

  it("StagingPlan.objects 决定节点，不再由 binder 重新推导", () => {
    const plan = planStaging({ lessonScript, contentModel, environment });
    plan.scenes[0]!.objects = [
      {
        id: "text-scene-1",
        kind: "text",
        scope: "scene",
        beatRefs: plan.scenes[0]!.beatRefs,
        lifecycle: "scene",
      },
    ];
    const { output } = bindStagingPlan({ plan, lessonScript, contentModel, components });
    const contentNodes = output.document.scenes[0]!.nodes.filter((node) => node.layoutIntent?.region !== "title");
    expect(contentNodes.every((node) => node.componentType === "text")).toBe(true);
  });

  it("交互意图在 v1 显式报告未绑定", () => {
    const { diagnostics } = bind();
    expect(diagnostics.some((diagnostic) => diagnostic.code === "STAGING_INTERACTION_UNBOUND")).toBe(true);
  });

  it("填空意图绑成场景交互", () => {
    const model = { ...contentModel, answer: { answer: "x = 2" } };
    const script = planLessonScript({ contentModel: model, policy: { id: "p", version: "1", practice: { fill: "auto" } } });
    const plan = planStaging({ lessonScript: script, contentModel: model, environment });
    const { output, diagnostics } = bindStagingPlan({ plan, lessonScript: script, contentModel: model, components });
    expect(output.document.scenes[0]!.interactions?.[0]?.kind).toBe("fill");
    expect(output.interactionBindings.length).toBe(1);
    const fillId = output.document.scenes[0]!.interactions![0]!.id;
    expect(diagnostics.some((diagnostic) => diagnostic.message.includes(fillId))).toBe(false);
  });

  it("选择题材料绑成题板与 choice", () => {
    const choiceModel = choiceContentModel();
    const script = planLessonScript({ contentModel: choiceModel, policy: { id: "p", version: "1", practice: { choice: "auto" } } });
    const plan = planStaging({ lessonScript: script, contentModel: choiceModel, environment });
    const { output } = bindStagingPlan({ plan, lessonScript: script, contentModel: choiceModel, components });
    const scene = output.document.scenes[0]!;
    const board = scene.nodes.find((node) => node.componentType === "board");
    expect(board?.layoutIntent?.region).toBe("board");
    expect(board?.props).toMatchObject({ panel: true });
    expect(scene.nodes.some((node) => node.componentType === "annotation")).toBe(true);
    expect(scene.interactions?.[0]).toMatchObject({ kind: "choice", correct: ["opt-B"] });
    expect(scene.nodes.some((node) => node.componentType === "text" && String((node.props as { text?: unknown }).text).includes("甲将"))).toBe(false);
  });

  it("默认保留选项但不生成 choice", () => {
    const choiceModel = choiceContentModel();
    const script = planLessonScript({ contentModel: choiceModel });
    const plan = planStaging({ lessonScript: script, contentModel: choiceModel, environment });
    const { output } = bindStagingPlan({ plan, lessonScript: script, contentModel: choiceModel, components });
    const scene = output.document.scenes[0]!;
    expect(scene.nodes.some((node) => node.componentType === "board")).toBe(true);
    expect(scene.interactions).toBeUndefined();
  });

  it("知识点绑成参考关系图", () => {
    const knowledgeModel: ContentModel = {
      schemaVersion: "content-model/1",
      id: "cm-knowledge",
      kind: "narrative",
      frame: {
        intent: "explain",
        contentKind: "narrative",
        audience: { language: "zh" },
        depth: "standard",
        requiredCapabilities: [],
      },
      sourceRefs: [],
      entities: [
        { id: "e-a", kind: "concept", label: "甲概念", description: "甲概念的解释" },
        { id: "e-b", kind: "concept", label: "乙概念", description: "乙概念的解释" },
      ],
      claims: [],
      relations: [{ id: "r1", kind: "other", fromRef: "e-a", toRef: "e-b" }],
      steps: [
        { id: "s-knowledge", kind: "knowledge", description: "甲概念和乙概念有关联。", relationRefs: ["r1"] },
        { id: "s-conclusion", kind: "conclusion", description: "所以两者相关。" },
      ],
      assumptions: [],
      uncertainties: [],
    };
    const script = planLessonScript({ contentModel: knowledgeModel, policy: { id: "dp-test", version: "1", introduceKnowledge: true } });
    const referenceEnvironment: VisualEnvironment = {
      ...environment,
      capabilities: [
        { id: "visual.reference", slot: "scene.reference", source: "component", available: true, fallbacks: [] },
      ],
    };
    const plan = planStaging({ lessonScript: script, contentModel: knowledgeModel, environment: referenceEnvironment });
    expect(plan.scenes).toHaveLength(2);
    expect(plan.scenes[0]!.grammar).toBe("relation-graph");
    const { output } = bindStagingPlan({
      plan,
      lessonScript: script,
      contentModel: knowledgeModel,
      components,
      environment: referenceEnvironment,
    });
    const scene = output.document.scenes[0]!;
    expect(scene.layout.template).toBe("board");
    expect(scene.nodes.some((node) => node.componentType === "reference-card")).toBe(true);
    expect(scene.beats.some((beat) => (beat.partChanges?.length ?? 0) > 0)).toBe(true);
    expect(output.document.ui?.nodes.some((node) => node.layoutIntent?.uiSlot === "top-left")).toBe(true);
  });

  it("时间轴绑成 timeline 节点", () => {
    const timelineModel: ContentModel = {
      schemaVersion: "content-model/1",
      id: "cm-timeline",
      kind: "narrative",
      frame: {
        intent: "explain",
        contentKind: "narrative",
        audience: { language: "zh" },
        depth: "standard",
        requiredCapabilities: [],
      },
      sourceRefs: [],
      entities: [],
      claims: [],
      relations: [],
      layout: "timeline",
      steps: [
        { id: "t1", kind: "reason", title: "1945 年", description: "1945 年第二次世界大战结束。" },
        { id: "t2", kind: "reason", title: "1949 年", description: "1949 年新中国成立。" },
        { id: "t3", kind: "conclusion", description: "两个时间点相隔四年。" },
      ],
      assumptions: [],
      uncertainties: [],
    };
    const script = planLessonScript({ contentModel: timelineModel });
    const timelineEnvironment: VisualEnvironment = {
      ...environment,
      capabilities: [
        { id: "visual.timeline", slot: "scene.main", source: "component", available: true, fallbacks: [] },
      ],
    };
    const plan = planStaging({ lessonScript: script, contentModel: timelineModel, environment: timelineEnvironment });
    expect(plan.scenes[0]!.objects.some((object) => object.kind === "timeline")).toBe(true);
    const { output } = bindStagingPlan({
      plan,
      lessonScript: script,
      contentModel: timelineModel,
      components,
      environment: timelineEnvironment,
    });
    const scene = output.document.scenes[0]!;
    expect(scene.layout.template).toBe("center");
    const node = scene.nodes.find((candidate) => candidate.componentType === "timeline");
    expect((node?.props as { events?: unknown[] }).events).toHaveLength(2);
  });

  it("时间轴缺组件时退回纯文字", () => {
    const timelineModel: ContentModel = {
      schemaVersion: "content-model/1",
      id: "cm-timeline-fallback",
      kind: "narrative",
      frame: {
        intent: "explain",
        contentKind: "narrative",
        audience: { language: "zh" },
        depth: "standard",
        requiredCapabilities: [],
      },
      sourceRefs: [],
      entities: [],
      claims: [],
      relations: [],
      layout: "timeline",
      steps: [
        { id: "t1", kind: "reason", description: "第一件事。" },
        { id: "t2", kind: "reason", description: "第二件事。" },
      ],
      assumptions: [],
      uncertainties: [],
    };
    const script = planLessonScript({ contentModel: timelineModel });
    const timelineEnvironment: VisualEnvironment = {
      ...environment,
      capabilities: [{ id: "visual.timeline", slot: "scene.main", source: "component", available: true, fallbacks: [] }],
    };
    const plan = planStaging({ lessonScript: script, contentModel: timelineModel, environment: timelineEnvironment });
    const withoutTimeline = { ...components, components: components.components.filter((component) => !component.implements.includes("visual.timeline")) };
    const { output } = bindStagingPlan({
      plan,
      lessonScript: script,
      contentModel: timelineModel,
      components: withoutTimeline,
      environment: timelineEnvironment,
    });
    const scene = output.document.scenes[0]!;
    expect(scene.layout.template).toBe("lecture");
    expect(scene.nodes.every((node) => node.componentType === "text")).toBe(true);
  });

  it("对比栏绑成 compare 节点", () => {
    const comparisonModel: ContentModel = {
      schemaVersion: "content-model/1",
      id: "cm-compare",
      kind: "comparative",
      frame: {
        intent: "compare",
        contentKind: "comparative",
        audience: { language: "zh" },
        depth: "standard",
        requiredCapabilities: [],
      },
      sourceRefs: [],
      entities: [
        { id: "e-a", kind: "concept", label: "甲" },
        { id: "e-b", kind: "concept", label: "乙" },
      ],
      claims: [],
      relations: [],
      comparison: {
        dimensions: ["成本", "速度"],
        columns: [
          { ref: "a", label: "甲", values: [{ dimension: "成本", text: "低" }, { dimension: "速度", text: "快" }] },
          { ref: "b", label: "乙", values: [{ dimension: "成本", text: "高" }, { dimension: "速度", text: "慢" }] },
        ],
      },
      steps: [
        { id: "s1", kind: "reason", description: "甲成本低、速度快。" },
        { id: "s2", kind: "reason", description: "乙成本高、速度慢。" },
        { id: "s3", kind: "conclusion", description: "按需求取舍。" },
      ],
      assumptions: [],
      uncertainties: [],
    };
    const script = planLessonScript({ contentModel: comparisonModel });
    const comparisonEnvironment: VisualEnvironment = {
      ...environment,
      capabilities: [
        { id: "visual.compare", slot: "scene.main", source: "component", available: true, fallbacks: [] },
      ],
    };
    const plan = planStaging({ lessonScript: script, contentModel: comparisonModel, environment: comparisonEnvironment });
    expect(plan.scenes[0]!.objects.some((object) => object.kind === "comparison")).toBe(true);
    const { output } = bindStagingPlan({
      plan,
      lessonScript: script,
      contentModel: comparisonModel,
      components,
      environment: comparisonEnvironment,
    });
    const scene = output.document.scenes[0]!;
    expect(scene.layout.template).toBe("center");
    expect(scene.nodes.map((node) => node.componentType)).toEqual(["compare"]);
  });

  it("坐标事实绑成 plot 节点", () => {
    const plotModel: ContentModel = {
      schemaVersion: "content-model/1",
      id: "cm-plot",
      kind: "narrative",
      frame: {
        intent: "explain",
        contentKind: "narrative",
        audience: { language: "zh" },
        depth: "standard",
        requiredCapabilities: [],
      },
      sourceRefs: [],
      entities: [],
      claims: [],
      relations: [],
      plots: [{ kind: "numberline", id: "p1", stepRef: "s1", points: [{ value: 2, label: "x=2" }] }],
      steps: [
        { id: "s1", kind: "reason", description: "在数轴上标出 x = 2。" },
        { id: "s2", kind: "conclusion", description: "所以 x = 2。" },
      ],
      assumptions: [],
      uncertainties: [],
    };
    const script = planLessonScript({ contentModel: plotModel });
    const plan = planStaging({ lessonScript: script, contentModel: plotModel, environment });
    const { output } = bindStagingPlan({
      plan,
      lessonScript: script,
      contentModel: plotModel,
      components,
      ...(generalDomainPack.composition.composeProps ? { composeProps: generalDomainPack.composition.composeProps } : {}),
    });
    const node = output.document.scenes[0]!.nodes.find((candidate) => candidate.componentType === "plot");
    expect((node?.props as { kind?: string }).kind).toBe("numberline");
  });

  it("讲解拍绑成 objects 场景", () => {
    const objectModel: ContentModel = {
      schemaVersion: "content-model/1",
      id: "cm-objects",
      kind: "narrative",
      frame: {
        intent: "explain",
        contentKind: "narrative",
        audience: { language: "zh" },
        depth: "standard",
        requiredCapabilities: [],
      },
      sourceRefs: [],
      entities: [
        { id: "e-a", kind: "concept", label: "甲概念", description: "甲概念的解释" },
        { id: "e-b", kind: "concept", label: "乙概念", description: "乙概念的解释" },
      ],
      claims: [],
      relations: [],
      steps: [
        { id: "s1", kind: "reason", description: "甲概念和乙概念相互关联。" },
        { id: "s2", kind: "conclusion", description: "所以两者相关。" },
      ],
      assumptions: [],
      uncertainties: [],
    };
    const script = planLessonScript({ contentModel: objectModel });
    const plan = planStaging({ lessonScript: script, contentModel: objectModel, environment });
    const { output } = bindStagingPlan({ plan, lessonScript: script, contentModel: objectModel, components });
    const node = output.document.scenes[0]!.nodes.find((candidate) => candidate.componentType === "objects");
    expect((node?.props as { items?: unknown[] }).items).toHaveLength(2);
  });

  it("FlowMaterial 绑成主画面", () => {
    const plan = planStaging({ lessonScript, contentModel, environment, flowMaterial });
    expect(plan.scenes[0]!.grammar).toBe("causal-chain");
    const { output } = bindStagingPlan({ plan, lessonScript, contentModel, components, flowMaterial });
    expect(SceneRepresentationSchema.safeParse(output).success).toBe(true);
    const scene = output.document.scenes[0]!;
    const node = scene.nodes.find((candidate) => candidate.componentType === "flowchart");
    expect(node?.layoutIntent?.region).toBe("content");
    expect(scene.layout.template).toBe("center");
    expect((node?.props as { mainPath?: string[] }).mainPath).toEqual(["g", "t", "r"]);
  });

  it("Flow 节点按 Beat 逐拍出现，边在两端后出现", () => {
    const plan = planStaging({ lessonScript, contentModel, environment, flowMaterial });
    const { output } = bindStagingPlan({ plan, lessonScript, contentModel, components, flowMaterial });
    const beats = output.document.scenes[0]!.beats;
    const changes = (beatId: string) => beats.find((beat) => beat.id === beatId)?.partChanges ?? [];

    expect(changes("beat-s1").some((change) => change.part === "flow-scene-1#n-g" && change.action === "show")).toBe(true);
    expect(changes("beat-s1").some((change) => change.part === "flow-scene-1#a-e1" && change.action === "show")).toBe(false);
    expect(changes("beat-s2").some((change) => change.part === "flow-scene-1#n-t" && change.action === "show")).toBe(true);
    expect(changes("beat-s2").some((change) => change.part === "flow-scene-1#a-e1" && change.action === "show")).toBe(true);
    expect(changes("beat-s2").some((change) => change.part === "flow-scene-1#x-w" && change.action === "show")).toBe(true);
    expect(changes("beat-s4").some((change) => change.part === "flow-scene-1#n-r" && change.action === "show")).toBe(true);
    expect(changes("beat-s4").some((change) => change.part === "flow-scene-1#a-e3" && change.action === "show")).toBe(true);
  });

  it("ScenarioMaterial 绑成浮层并按 Beat 出现", () => {
    const plan = planStaging({ lessonScript, contentModel, environment, scenarioMaterial });
    expect(plan.scenes[0]!.objects.some((object) => object.kind === "scenario")).toBe(true);
    const { output } = bindStagingPlan({ plan, lessonScript, contentModel, components, scenarioMaterial });
    expect(SceneRepresentationSchema.safeParse(output).success).toBe(true);
    const scene = output.document.scenes[0]!;
    const overlay = scene.nodes.find((node) => node.componentType === "scenario");
    expect(overlay?.layoutIntent?.region).toBe("overlay");
    expect(scene.beats.find((beat) => beat.id === "beat-s1")?.partChanges?.some((change) => change.part === "scenario-scene-1#e-jia" && change.action === "show")).toBe(true);
    expect(scene.beats.find((beat) => beat.id === "beat-s2")?.partChanges?.some((change) => change.part === "scenario-scene-1#e-yi" && change.action === "show")).toBe(true);
  });

  it("多画布按幕选择 canvas", () => {
    const model: ContentModel = {
      schemaVersion: "content-model/1",
      id: "cm-two-canvases",
      kind: "procedural",
      frame: {
        intent: "explain",
        contentKind: "procedural",
        audience: { language: "zh" },
        depth: "standard",
        requiredCapabilities: [],
      },
      sourceRefs: [],
      entities: [],
      claims: [],
      relations: [],
      sections: [
        { id: "sec1", title: "第一幕" },
        { id: "sec2", title: "第二幕" },
      ],
      steps: [
        { id: "s1", kind: "reason", section: "sec1", description: "第一步。" },
        { id: "s2", kind: "reason", section: "sec2", description: "第二步。" },
      ],
      assumptions: [],
      uncertainties: [],
    };
    const script = planLessonScript({ contentModel: model });
    const material: ScenarioMaterial = {
      schemaVersion: "scenario-bundle/2",
      id: "sm-two",
      panels: [],
      canvases: [
        {
          id: "cv-1",
          visual: {
            groups: [],
            entities: [{ id: "e1", kind: "person", label: "第一幕" }],
            relations: [],
          },
          steps: [{ stepRef: "s1", addedRefs: ["e1"] }],
        },
        {
          id: "cv-2",
          visual: {
            groups: [],
            entities: [{ id: "e2", kind: "person", label: "第二幕" }],
            relations: [],
          },
          steps: [{ stepRef: "s2", addedRefs: ["e2"] }],
        },
      ],
    };
    const plan = planStaging({ lessonScript: script, contentModel: model, environment, scenarioMaterial: material });
    expect(plan.scenes).toHaveLength(2);
    const { output } = bindStagingPlan({ plan, lessonScript: script, contentModel: model, components, scenarioMaterial: material });
    const labels = output.document.scenes.map((scene) => {
      const overlay = scene.nodes.find((node) => node.componentType === "scenario");
      return (overlay?.props as { entities?: Array<{ label?: string }> }).entities?.[0]?.label;
    });
    expect(labels).toEqual(["第一幕", "第二幕"]);
  });

  it("同一段多画布按画布切幕", () => {
    const model: ContentModel = {
      schemaVersion: "content-model/1",
      id: "cm-canvas-split",
      kind: "procedural",
      frame: {
        intent: "explain",
        contentKind: "procedural",
        audience: { language: "zh" },
        depth: "standard",
        requiredCapabilities: [],
      },
      sourceRefs: [],
      entities: [],
      claims: [],
      relations: [],
      sections: [{ id: "sec", title: "全过程" }],
      steps: [
        { id: "s1", kind: "reason", section: "sec", description: "第一步。" },
        { id: "s2", kind: "reason", section: "sec", description: "第二步。" },
      ],
      assumptions: [],
      uncertainties: [],
    };
    const script = planLessonScript({ contentModel: model });
    const material: ScenarioMaterial = {
      schemaVersion: "scenario-bundle/2",
      id: "sm-same-section",
      panels: [],
      canvases: [
        {
          id: "cv-1",
          visual: { groups: [], entities: [{ id: "e1", kind: "person", label: "第一画布" }], relations: [] },
          steps: [{ stepRef: "s1", addedRefs: ["e1"] }],
        },
        {
          id: "cv-2",
          visual: { groups: [], entities: [{ id: "e2", kind: "person", label: "第二画布" }], relations: [] },
          steps: [{ stepRef: "s2", addedRefs: ["e2"] }],
        },
      ],
    };
    const plan = planStaging({ lessonScript: script, contentModel: model, environment, scenarioMaterial: material });
    expect(plan.scenes).toHaveLength(2);
    const { output } = bindStagingPlan({ plan, lessonScript: script, contentModel: model, components, scenarioMaterial: material });
    const labels = output.document.scenes.map((scene) => {
      const overlay = scene.nodes.find((node) => node.componentType === "scenario");
      return (overlay?.props as { entities?: Array<{ label?: string }> }).entities?.[0]?.label;
    });
    expect(labels).toEqual(["第一画布", "第二画布"]);
  });

  it("FigureMaterial 绑成领域图节点", () => {
    const plan = planStaging({ lessonScript, contentModel, environment, figureMaterial });
    expect(plan.scenes[0]!.objects.some((object) => object.kind === "figure")).toBe(true);
    const { output } = bindStagingPlan({
      plan,
      lessonScript,
      contentModel,
      components,
      figureMaterial,
      composeProps: () => ({ canvas: { width: 100, height: 100 } }),
    });
    expect(SceneRepresentationSchema.safeParse(output).success).toBe(true);
    const scene = output.document.scenes[0]!;
    const contentNodes = scene.nodes.filter((candidate) => candidate.layoutIntent?.region !== "title");
    expect(contentNodes.map((candidate) => candidate.componentType)).toEqual(["diagram"]);
    expect((contentNodes[0]?.props as { canvas?: unknown }).canvas).toEqual({ width: 100, height: 100 });
  });

  it("阶段包装输出 SceneRepresentation", async () => {
    const stage = defineStagingStage({ environment, components });
    const outcome = await stage.execute(undefined as never, { lessonScript, contentModel });
    expect(outcome.status).toBe("succeeded");
    if (outcome.status !== "succeeded") return;
    const output: SceneRepresentation = outcome.output;
    expect(output.schemaVersion).toBe("scene-representation/2");
    expect(stage.artifactKind).toBe("scene-representation");
  });

  it("文本拍按旁白分句挂上 partChanges", () => {
    const base = {
      version: "1",
      propsSchema: { parse: (input: unknown) => input },
      measurementCapability: "measure.text",
      rendererCapabilities: ["renderer.web"],
      semanticCategory: "text",
      implements: ["visual.text"],
      expand: (_props: unknown, ctx: { ref: (localId: string) => string }) => ({ kind: "group" as const, id: ctx.ref("root"), children: [] }),
    };
    const sentenceText: ComponentRecipe = {
      ...base,
      type: "text",
      parts: (props) => {
        const sentences = (props as { sentences?: string[] }).sentences ?? [];
        return sentences.length > 1 ? sentences.map((_, index) => ({ name: `sent-${index}`, enter: "fade" as const })) : [];
      },
    };
    const plainText: ComponentRecipe = { ...base, type: "text" };
    const model: ContentModel = {
      schemaVersion: "content-model/1",
      id: "cm-sentence",
      kind: "narrative",
      frame: { intent: "explain", contentKind: "narrative", audience: { language: "zh" }, depth: "standard", requiredCapabilities: [] },
      sourceRefs: [],
      entities: [],
      claims: [],
      relations: [],
      material: [],
      steps: [{ id: "s1", kind: "knowledge", description: "甲。乙。" }],
      assumptions: [],
      uncertainties: [],
    };
    const beat: LessonBeat = {
      id: "b1",
      stepRef: "s1",
      narration: { text: "甲。乙。", sentences: ["甲", "乙"], claimRefs: [], semanticRefs: [] },
      teaching: { emphasisRefs: [] },
      interactionIntents: [],
    };
    const script: LessonScript = {
      schemaVersion: "lesson-script/1",
      id: "ls-sentence",
      contentModelRef: model.id,
      beats: [beat],
      diagnostics: [],
    };
    const plan: StagingPlan = {
      version: 1,
      lessonScriptRef: script.id,
      contentModelRef: model.id,
      scenes: [
        {
          id: "scene-1",
          beatRefs: ["b1"],
          grammar: "text",
          layout: "center",
          layoutRule: { template: "center" },
          objects: [{ id: "text-b1", kind: "text", scope: "beat", beatRefs: ["b1"], lifecycle: "transient" }],
        },
      ],
      decisions: [],
      diagnostics: [],
    };
    const bindWith = (recipes: ComponentRecipe[]) =>
      bindStagingPlan({
        plan,
        lessonScript: script,
        contentModel: model,
        components: { ...components, components: recipes },
      }).output.document.scenes[0]!;

    const scene = bindWith([sentenceText]);
    expect(scene.layout).toMatchObject({ replace: true });
    expect(scene.beats[0]!.partChanges).toEqual([
      { part: "n-b1#sent-0", action: "show", sentence: 0 },
      { part: "n-b1#sent-1", action: "show", sentence: 1 },
    ]);
    expect((scene.nodes[0]!.props as { sentences?: string[] }).sentences).toEqual(["甲", "乙"]);

    const plain = bindWith([plainText]);
    expect(plain.beats[0]!.partChanges).toBeUndefined();
  });
});
