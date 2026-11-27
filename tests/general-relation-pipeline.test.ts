import { describe, expect, it } from "vitest";
import type { ComponentSnapshot, ContentModel, DirectionPlan } from "@aniany/contracts";
import { textRecipe } from "@aniany/contracts/testing";
import { entryRecipe, knowledgeCardRecipe, relationDiagramRecipe, stepsRecipe } from "@aniany/components";
import { generalDomainPack } from "@aniany/domains";
import { defineCompositionStage } from "@aniany/authoring";
import { compileDocument } from "@aniany/engine";

const components: ComponentSnapshot = {
  schemaVersion: "component-snapshot/1",
  id: "cs",
  targetProfile: "web",
  components: [
    textRecipe("text", { implements: ["visual.text"] }),
    stepsRecipe("steps"),
    relationDiagramRecipe({ type: "diagram" }),
    knowledgeCardRecipe("knowledge-card"),
    entryRecipe("entry"),
  ],
  contentHash: "cs",
};

const contentModel: ContentModel = {
  schemaVersion: "content-model/1",
  id: "cm",
  kind: "narrative",
  frame: {
    intent: "explain",
    contentKind: "narrative",
    audience: { language: "zh" },
    depth: "standard",
    requiredCapabilities: ["visual.steps"],
  },
  sourceRefs: [],
  entities: [
    { id: "e1", label: "蒸发", description: "液态水变成水蒸气" },
    { id: "e2", label: "凝结" },
    { id: "e3", label: "降水" },
  ],
  claims: [],
  relations: [
    { id: "r1", kind: "sequence", fromRef: "e1", toRef: "e2" },
    { id: "r2", kind: "sequence", fromRef: "e2", toRef: "e3" },
  ],
  steps: [{ id: "step-relations", title: "知识关系", kind: "knowledge", description: "本题涉及的概念：蒸发、凝结、降水。", relationRefs: ["r1", "r2"] }],
  assumptions: [],
  uncertainties: [],
};

/** 知识点一幕：介绍一拍 + 「蒸发」一拍（强调该概念），之后还有一幕讲别的（回看入口在那时出现）。 */
function directionPlan(): DirectionPlan {
  const beat = (id: string, emphasisRefs: string[], text: string, intents: DirectionPlan["scenes"][number]["beats"][number]["interactionIntents"] = []) => ({
    id,
    contentStepRef: "step-relations",
    semanticRefs: ["e1"],
    heading: "知识关系",
    visual: { requiredCapabilities: ["visual.steps"], preferredCapabilities: [], emphasisRefs, reference: true },
    narration: { text, sentences: [text], claimRefs: [], semanticRefs: [] },
    interactionIntents: intents,
  });
  return {
    schemaVersion: "direction-plan/1",
    id: "dp",
    contentModelRef: "cm",
    scenes: [
      {
        id: "s1",
        role: "introduce",
        beats: [
          beat("b1", [], "本题涉及的概念：蒸发、凝结、降水。", [
            { id: "ii-b1-reveal", beatRef: "b1", purpose: "reveal", learnerAction: "tap", targetRefs: ["step-relations"], requiredCapabilities: ["interaction.reveal"] },
          ]),
          beat("b2", ["e1"], "蒸发：液态水变成水蒸气。"),
        ],
      },
      {
        id: "s2",
        role: "develop",
        beats: [{ ...beat("b3", [], "接着讲"), contentStepRef: "s-other", heading: undefined, visual: { requiredCapabilities: ["visual.text"], preferredCapabilities: [], emphasisRefs: [] } }],
      },
    ],
    diagnostics: [],
  };
}

const settings = {
  themePreset: "classroom",
  measurerProfile: "naive-text/1",
  layoutEngine: { id: "stack", version: "1" },
  components,
  limits: {},
  viewport: { width: 1920, height: 1080 },
};

describe("general 知识点端到端（composition → compile）", () => {
  const compose = (snapshot: ComponentSnapshot) =>
    defineCompositionStage({ components: snapshot, layoutPolicy: generalDomainPack.composition.layout, composeProps: generalDomainPack.composition.composeProps }).execute(undefined as never, {
      directionPlan: directionPlan(),
      contentModel,
      components: snapshot,
      patterns: [],
    });

  it("知识点成一幕，图结构常驻", async () => {
    const out = await compose(components);
    if (out.status !== "succeeded") throw new Error("失败");
    const scene = out.output.document.scenes[0]!;
    expect(scene.layout.template).toBe("board");
    expect(scene.nodes.map((n) => [n.id, n.componentType, n.beatId, n.layoutIntent?.region, (n.props as { mode?: string }).mode])).toEqual([
      ["reference-s1", "knowledge-card", "b1", "board", "diagram"],
    ]);
    const props = scene.nodes[0]!.props as { concepts: Array<{ label: string }> };
    expect(props.concepts.map((c) => c.label)).toEqual(["蒸发", "凝结", "降水"]);
    expect(scene.beats.find((beat) => beat.id === "b1")?.partChanges).toEqual(
      expect.arrayContaining([{ part: "reference-s1#e-e1", action: "show", sentence: 0, group: 0 }])
    );
    const changes = scene.beats.flatMap((beat) => beat.partChanges ?? []);
    expect(changes.some((change) => change.part.includes("#def-"))).toBe(false);
    expect(compileDocument(out.output.document, settings).ok).toBe(true);
  });

  it("下一幕出现回看入口，点开卡片", async () => {
    const out = await compose(components);
    if (out.status !== "succeeded") throw new Error("失败");
    const ui = out.output.document.ui!;
    expect(ui.nodes.map((n) => [n.id, n.componentType, n.beatId, n.layoutIntent?.uiSlot, n.layoutIntent?.appear])).toEqual([
      ["reference-b1", "knowledge-card", "b3", "overlay", "on-demand"],
      ["entry-b1", "entry", "b3", "top-left", undefined],
    ]);
    expect(ui.nodes[0]!.props).toMatchObject({ title: "知识关系", mode: "full" });
    expect((ui.nodes[0]!.props.concepts as Array<{ description?: string }>).some((concept) => concept.description)).toBe(true);
    expect(ui.nodes[1]!.props).toMatchObject({ icon: "book", label: "知识关系" });
    expect(ui.interactions).toEqual([{ id: "ii-b1-reveal", kind: "reveal", trigger: "entry-b1", targets: ["reference-b1"] }]);
    const playable = JSON.parse(compileDocument(out.output.document, settings).playable) as { interactions?: unknown[] };
    expect(playable.interactions).toHaveLength(1);
  });

  it("缺知识卡片时退回普通画面", async () => {
    const plain: ComponentSnapshot = { ...components, components: components.components.filter((c) => c.type !== "knowledge-card") };
    const out = await compose(plain);
    if (out.status !== "succeeded") throw new Error("失败");
    expect(out.output.document.ui).toBeUndefined();
    expect(out.output.document.scenes[0]!.nodes.some((n) => n.layoutIntent?.region === "board")).toBe(false);
  });
});
