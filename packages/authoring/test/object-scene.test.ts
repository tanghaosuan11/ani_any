import { describe, expect, it } from "vitest";
import type { BeatPlan, ContentModel, DirectionPlan } from "@aniany/contracts";
import { textRecipe } from "@aniany/contracts/testing";
import { objectsRecipe, stepsRecipe } from "@aniany/components";
import { defineCompositionStage } from "../src/composition";
import { buildObjectScene } from "../src/composition-objects";
import { contentNodeOf, type ContentNodeContext } from "../src/composition-content";

const contentModel = {
  entities: [
    { id: "e1", label: "出牌", description: "和桌面牌同色或同数字" },
    { id: "e2", label: "摸牌" },
    { id: "e3", label: "喊 UNO" },
    { id: "e4", label: "结算" },
  ],
  relations: [{ id: "r1", kind: "sequence", fromRef: "e1", toRef: "e2" }],
  steps: [{ id: "s1", kind: "reason", relationRefs: ["r1"] }],
} as unknown as ContentModel;

const beat = {
  id: "b1",
  contentStepRef: "s1",
  semanticRefs: ["e1", "e2"],
  visual: { requiredCapabilities: [], preferredCapabilities: [], emphasisRefs: [] },
  narration: { text: "先出牌，再摸牌", sentences: [], claimRefs: [], semanticRefs: [] },
  interactionIntents: [],
} as unknown as BeatPlan;

const unoModel = {
  kind: "procedural",
  entities: [{ id: "n1", label: "UNO 牌组", description: "四色数字牌与功能牌" }],
  relations: [],
  steps: [
    { id: "step-reason-1", kind: "reason", description: "准备：一副 UNO 牌，每人发 7 张。" },
    { id: "step-reason-2", kind: "reason", description: "出牌：出的牌须与顶牌颜色或数字相同。" },
    { id: "step-reason-3", kind: "reason", description: "摸牌：没有能出的牌就摸一张。" },
    { id: "step-reason-4", kind: "reason", description: "喊 UNO：只剩一张牌时必须喊。" },
    { id: "step-reason-5", kind: "reason", description: "胜负：先出完手牌者获胜。" },
    { id: "step-conclusion", kind: "conclusion", description: "先出完手牌者获胜。" },
  ],
} as unknown as ContentModel;

describe("确定性物体场景", () => {
  it("有实体和关系时生成行场景", () => {
    const scene = buildObjectScene(beat, contentModel)!;
    expect(scene).toMatchObject({ beatRef: "b1", layout: "row" });
    expect(scene.items.map((item) => item.label)).toEqual(["出牌", "摸牌"]);
    expect(scene.items[0]?.detail).toBe("和桌面牌同色或同数字");
    expect(scene.relations?.[0]).toMatchObject({ from: "e1", to: "e2", kind: "arrow" });
  });

  it("没有足够实体时返回 undefined", () => {
    expect(
      buildObjectScene(
        { ...beat, contentStepRef: "missing", semanticRefs: [], narration: { ...beat.narration, text: "无关内容" }, visual: { ...beat.visual, emphasisRefs: [] } },
        contentModel
      )
    ).toBeUndefined();
  });

  it("超过 3 个实体改纵排", () => {
    const many = { ...beat, semanticRefs: ["e1", "e2", "e3", "e4"] };
    expect(buildObjectScene(many, contentModel)?.layout).toBe("column");
  });

  it("强调实体带 primary 色", () => {
    const scene = buildObjectScene({ ...beat, visual: { ...beat.visual, emphasisRefs: ["e2"] } }, contentModel)!;
    expect(scene.items.find((item) => item.id === "e2")?.tone).toBe("primary");
    expect(scene.items.find((item) => item.id === "e1")?.tone).toBeUndefined();
  });

  it("旁白提到的实体补足场景", () => {
    const model = {
      kind: "narrative",
      entities: [
        { id: "a", label: "配对规则", description: "同色或同数字" },
        { id: "b", label: "摸牌堆" },
      ],
      relations: [],
      steps: [],
    } as unknown as ContentModel;
    const scene = buildObjectScene(
      { ...beat, contentStepRef: "missing", semanticRefs: [], narration: { ...beat.narration, text: "先看配对规则，再看摸牌堆。" } },
      model
    )!;
    expect(scene.items.map((item) => item.label)).toEqual(["配对规则", "摸牌堆"]);
  });

  it("procedural 用步骤短名，并高亮当前拍", () => {
    const scene = buildObjectScene({ ...beat, contentStepRef: "step-reason-2", semanticRefs: [], narration: { ...beat.narration, text: "出牌" } }, unoModel)!;
    expect(scene.layout).toBe("column");
    expect(scene.items.map((item) => item.label)).toEqual(["准备", "出牌", "摸牌", "喊 UNO", "胜负"]);
    expect(scene.items.find((item) => item.id === "step-reason-2")?.tone).toBe("primary");
    expect(scene.items.find((item) => item.id === "step-reason-1")?.tone).toBeUndefined();
  });

  it("procedural 只有一步时不生成场景", () => {
    const model = { ...unoModel, steps: [{ id: "only", kind: "reason", description: "准备：一副牌。" }] } as unknown as ContentModel;
    expect(buildObjectScene({ ...beat, contentStepRef: "only", semanticRefs: [] }, model)).toBeUndefined();
  });

  it("有情景浮层时不再叠物体场景", async () => {
    const components = {
      schemaVersion: "component-snapshot/1" as const,
      id: "cs",
      targetProfile: "web" as const,
      components: [objectsRecipe(), stepsRecipe("steps"), textRecipe("scenario", { implements: ["visual.scenario"] })],
      contentHash: "cs",
    };
    const plan = {
      schemaVersion: "direction-plan/1",
      id: "dp",
      contentModelRef: "cm",
      scenes: [
        {
          id: "s1",
          role: "develop",
          beats: [
            {
              ...beat,
              visual: { requiredCapabilities: ["visual.objects", "visual.steps"], preferredCapabilities: [], emphasisRefs: [] },
            },
          ],
        },
      ],
      diagnostics: [],
    } as unknown as DirectionPlan;
    const model = {
      ...contentModel,
      kind: "procedural",
      frame: { intent: "how-to", contentKind: "procedural", audience: { language: "zh" }, depth: "standard", requiredCapabilities: [] },
    } as unknown as ContentModel;
    const stage = defineCompositionStage({ components });
    const plain = await stage.execute(undefined as never, { directionPlan: plan, contentModel: model, components, patterns: [] });
    if (plain.status !== "succeeded") throw new Error("失败");
    expect(plain.output.document.scenes[0]!.nodes.map((node) => node.componentType)).toContain("objects");

    const scenarios = {
      schemaVersion: "scenario-bundle/1" as const,
      id: "sb",
      panels: [{ stepRef: "s1", visual: { columns: [{ id: "c1", entities: ["e1", "e2"] }], entities: [{ id: "e1", kind: "group" as const, label: "出牌" }, { id: "e2", kind: "group" as const, label: "摸牌" }] }, reveal: [["e1", "e2"]] }],
    };
    const withOverlay = await stage.execute(undefined as never, { directionPlan: plan, contentModel: model, components, patterns: [], scenarios });
    if (withOverlay.status !== "succeeded") throw new Error("失败");
    const types = withOverlay.output.document.scenes[0]!.nodes.map((node) => node.componentType);
    expect(types).not.toContain("objects");
    expect(types).toContain("scenario");
  });

  it("objects 语义不足时 composition 退回 steps", () => {
    const components = {
      schemaVersion: "component-snapshot/1" as const,
      id: "cs",
      targetProfile: "web" as const,
      components: [objectsRecipe(), stepsRecipe("steps")],
      contentHash: "cs",
    };
    const context = {
      components,
      contentModel,
      composeProps: (item: BeatPlan, type: string) => (type === "steps" ? { items: [item.narration.text] } : undefined),
      hasFigurePlans: false,
      sceneIndex: 0,
      beatIndex: 0,
      capabilityGaps: [],
      notes: [],
    } as unknown as ContentNodeContext;
    const objectNode = contentNodeOf(beat, { ...context, requiredCapabilities: ["visual.objects", "visual.steps"] });
    expect(objectNode?.componentType).toBe("objects");
    const plain = contentNodeOf(
      { ...beat, contentStepRef: "missing", semanticRefs: [], narration: { ...beat.narration, text: "无关内容" }, visual: { ...beat.visual, emphasisRefs: [] } },
      { ...context, requiredCapabilities: ["visual.objects", "visual.steps"] }
    );
    expect(plain?.componentType).toBe("steps");
  });
});
