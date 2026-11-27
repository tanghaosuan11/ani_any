import { describe, expect, it } from "vitest";
import type { ContentModel, FigureMaterialBundle, FlowMaterial, LayoutPolicy, LessonScript, VisualEnvironment, VisualGrammar } from "@aniany/contracts";
import { goldenCases } from "../../../tests/fixtures/golden";
import { planLessonScript } from "../src/lesson-script";
import { DEFAULT_VISUAL_GRAMMARS } from "../src/visual-environment";
import { figureEntryForScene, planStaging } from "../src/staging-plan";

const contentModel = goldenCases[0]!.contentModel;
const lessonScript = planLessonScript({ contentModel });

function environment(overrides: Partial<Record<VisualGrammar["id"], boolean>> = {}): VisualEnvironment {
  return {
    version: "visual-environment/1",
    targetProfile: "web",
    capabilities: [],
    interactions: [],
    grammars: DEFAULT_VISUAL_GRAMMARS.map((grammar) => ({
      ...grammar,
      available: overrides[grammar.id] ?? true,
    })),
  };
}

describe("StagingPlan 规划", () => {
  it("数学推导选择 derivation，并生成方程对象", () => {
    const plan = planStaging({ lessonScript, contentModel, environment: environment() });
    expect(plan.version).toBe(1);
    expect(plan.lessonScriptRef).toBe(lessonScript.id);
    expect(plan.scenes).toHaveLength(1);
    const scene = plan.scenes[0]!;
    expect(scene.grammar).toBe("derivation");
    expect(scene.layout).toBe("derivation");
    expect(scene.beatRefs).toEqual(lessonScript.beats.map((beat) => beat.id));
    expect(scene.objects.some((object) => object.kind === "equation")).toBe(true);
    expect(plan.decisions[0]!.chosen.grammar).toBe("derivation");
    expect(plan.decisions[0]!.rejected.length).toBeGreaterThan(0);
  });

  it("FigureMaterial 按 beatRef 命中所在幕", () => {
    const target = lessonScript.beats[2]!;
    const material: FigureMaterialBundle = {
      schemaVersion: "figure-plan-bundle/2",
      id: "fm-beat",
      domain: "circuit",
      plans: [
        {
          beatRef: target.id,
          domain: "circuit",
          plan: { entities: [{ id: "b1", symbol: "battery" }], relations: [] },
        },
      ],
    };
    expect(figureEntryForScene(material, [lessonScript.beats[0]!], 0)).toBeUndefined();
    expect(figureEntryForScene(material, [target], 1)?.beatRef).toBe(target.id);
  });

  it("整题图落在首个非参考幕", () => {
    const model: ContentModel = {
      ...contentModel,
      steps: [
        { id: "s-know", kind: "knowledge", description: "先认识概念。", relationRefs: [] },
        ...(contentModel.steps ?? []),
      ],
    };
    const script = planLessonScript({ contentModel: model, policy: { id: "p", version: "1", introduceKnowledge: true } });
    const figureMaterial: FigureMaterialBundle = {
      schemaVersion: "figure-plan-bundle/2",
      id: "fm-whole",
      domain: "circuit",
      plans: [{ domain: "circuit", plan: { entities: [{ id: "b1", symbol: "battery" }], relations: [] } }],
    };
    const plan = planStaging({ lessonScript: script, contentModel: model, environment: environment(), figureMaterial });
    expect(plan.scenes[0]!.grammar).toBe("relation-graph");
    expect(plan.scenes[1]!.grammar).toBe("figure");
    expect(plan.scenes[1]!.objects.some((object) => object.kind === "figure")).toBe(true);
  });

  it("一个 Step 的 Beat 不跨 Scene", () => {
    const model: ContentModel = {
      ...contentModel,
      sections: [
        { id: "sec-1", title: "第一问" },
        { id: "sec-2", title: "第二问" },
      ],
      steps: (contentModel.steps ?? []).map((step, index) => ({ ...step, section: index < 3 ? "sec-1" : "sec-2" })),
    };
    const script = planLessonScript({ contentModel: model });
    const plan = planStaging({ lessonScript: script, contentModel: model, environment: environment() });
    expect(plan.scenes.length).toBe(2);
    const sceneOf = new Map<string, Set<number>>();
    plan.scenes.forEach((scene, index) => {
      for (const beatId of scene.beatRefs) {
        const beat = script.beats.find((candidate) => candidate.id === beatId);
        if (!beat) continue;
        const scenes = sceneOf.get(beat.stepRef) ?? new Set<number>();
        scenes.add(index);
        sceneOf.set(beat.stepRef, scenes);
      }
    });
    for (const scenes of sceneOf.values()) expect(scenes.size).toBe(1);
  });

  it("同一段落内公式与文字按视觉家族切幕", () => {
    const model: ContentModel = {
      ...contentModel,
      sections: [{ id: "sec-1", title: "全过程" }],
      steps: (contentModel.steps ?? []).map((step, index) => ({
        ...step,
        section: "sec-1",
        ...(index >= 2 ? { formula: undefined, transform: undefined } : {}),
      })),
    };
    const script = planLessonScript({ contentModel: model });
    const plan = planStaging({ lessonScript: script, contentModel: model, environment: environment() });
    expect(plan.scenes.length).toBe(2);
    expect(plan.scenes.map((scene) => scene.grammar)).toEqual(["derivation", "text"]);
  });

  it("叙述内容可跨 section 合并", () => {
    const model: ContentModel = {
      ...contentModel,
      kind: "narrative",
      frame: { ...contentModel.frame, contentKind: "narrative" },
      sections: [
        { id: "sec-1", title: "第一段" },
        { id: "sec-2", title: "第二段" },
      ],
      steps: (contentModel.steps ?? []).map((step, index) => ({
        ...step,
        kind: "reason",
        section: index < 2 ? "sec-1" : "sec-2",
        formula: undefined,
        transform: undefined,
      })),
    };
    const script = planLessonScript({ contentModel: model });
    const plan = planStaging({ lessonScript: script, contentModel: model, environment: environment() });
    expect(plan.scenes.length).toBe(1);
  });

  it("同一课的参考幕与推导幕使用不同 grammar", () => {
    const model: ContentModel = {
      ...contentModel,
      steps: [
        { id: "s-know", kind: "knowledge", description: "先认识概念。", relationRefs: [] },
        ...(contentModel.steps ?? []),
      ],
    };
    const script = planLessonScript({ contentModel: model, policy: { id: "p", version: "1", introduceKnowledge: true } });
    const plan = planStaging({ lessonScript: script, contentModel: model, environment: environment() });
    expect(plan.scenes.length).toBe(2);
    expect(plan.scenes[0]!.grammar).toBe("relation-graph");
    expect(plan.scenes[1]!.grammar).toBe("derivation");
  });

  it("grammar 容量不足时按 fallback 降级", () => {
    const constrained = environment();
    constrained.grammars = constrained.grammars.map((grammar) =>
      grammar.id === "derivation" ? { ...grammar, capacity: { ...grammar.capacity, maxNodes: 1 } } : grammar
    );
    const plan = planStaging({ lessonScript, contentModel, environment: constrained });
    expect(plan.scenes[0]!.grammar).toBe("text");
    expect(plan.decisions[0]!.rejected).toContainEqual({ candidate: "derivation", reason: "capacity-exceeded" });
  });

  it("derivation 不可用时回退 text 并记录原因", () => {
    const plan = planStaging({
      lessonScript,
      contentModel,
      environment: environment({ derivation: false, text: true }),
    });
    expect(plan.scenes[0]!.grammar).toBe("text");
    expect(plan.decisions[0]!.rejected).toContainEqual({ candidate: "derivation", reason: "capability-unavailable" });
  });

  it("有可用 FlowMaterial 时选择 causal-chain", () => {
    const flowMaterial: FlowMaterial = {
      schemaVersion: "flow-plan/2",
      id: "fm-1",
      chart: {
        mode: "solve",
        nodes: [
          { id: "g", kind: "given", text: "已知", stepRef: "s1" },
          { id: "r", kind: "result", text: "结论", stepRef: "s5" },
        ],
        edges: [{ id: "e", from: "g", to: "r" }],
        mainPath: ["g", "r"],
      },
    };
    const plan = planStaging({ lessonScript, contentModel, environment: environment(), flowMaterial });
    expect(plan.scenes[0]!.grammar).toBe("causal-chain");
    expect(plan.scenes[0]!.objects.some((object) => object.kind === "flow")).toBe(true);
  });

  it("消费 LayoutPolicy：用户表格要求不被 grammar 默认版式覆盖", () => {
    const layout: LayoutPolicy = {
      id: "layout.test",
      version: "1",
      default: { template: "center" },
      rules: [{ when: { layout: "table" }, layout: { template: "table", columns: 2 } }],
    };
    const model: ContentModel = { ...contentModel, layout: "table" };
    const script = planLessonScript({ contentModel: model });
    const plan = planStaging({
      lessonScript: script,
      contentModel: model,
      environment: environment(),
      policy: { id: "staging.test", version: "1", layout },
    });
    expect(plan.scenes[0]!.layout).toBe("table");
    expect(plan.scenes[0]!.layoutRule.columns).toBe(2);
  });

  it("同一输入得到同一计划", () => {
    const first = planStaging({ lessonScript, contentModel, environment: environment() });
    const second = planStaging({ lessonScript, contentModel, environment: environment() });
    expect(JSON.stringify(first)).toBe(JSON.stringify(second));
  });
});
