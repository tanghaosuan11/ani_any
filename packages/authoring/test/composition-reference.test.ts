import { describe, expect, it } from "vitest";
import type { ComponentSnapshot, ContentModel, DirectionPlan } from "@aniany/contracts";
import { referenceReviewUi, referenceSceneNodes } from "../src/composition-reference";

const content = {
  steps: [{ id: "s1", kind: "knowledge", relationRefs: ["r1"] }],
  entities: [
    { id: "a", label: "A", description: "定义 A" },
    { id: "b", label: "B", description: "定义 B" },
  ],
  relations: [{ id: "r1", kind: "causes", fromRef: "a", toRef: "b" }],
} as unknown as ContentModel;

const direction = {
  scenes: [
    {
      id: "scene-1",
      beats: [
        {
          id: "b1",
          contentStepRef: "s1",
          visual: { reference: true, emphasisRefs: [] },
          narration: { text: "本题涉及：A", sentences: [], claimRefs: [], semanticRefs: [] },
          interactionIntents: [{ id: "reveal-1", beatRef: "b1", purpose: "reveal", learnerAction: "tap", targetRefs: ["s1"], requiredCapabilities: ["interaction.reveal"] }],
        },
        {
          id: "b2",
          contentStepRef: "s1",
          visual: { reference: true, emphasisRefs: ["b"] },
          narration: { text: "B", sentences: [], claimRefs: [], semanticRefs: [] },
        },
      ],
    },
  ],
} as unknown as DirectionPlan;

const components = {
  components: [
    { type: "knowledge-card", implements: ["visual.reference"] },
    { type: "entry", implements: ["visual.entry"] },
  ],
} as unknown as ComponentSnapshot;

describe("知识参考幕", () => {
  it("只画关系图，不塞定义", () => {
    const scene = referenceSceneNodes(direction.scenes[0]!, content, components, [])!;
    expect(scene.board!.props).toMatchObject({ mode: "diagram" });
    expect((scene.board!.props.concepts as Array<{ description?: string }>).every((concept) => concept.description === undefined)).toBe(true);
  });

  it("回看卡保留完整定义", () => {
    const ui = referenceReviewUi(direction.scenes[0]!.beats[0]!, "b3", content, components, [])!;
    expect(ui.nodes[0]!.props).toMatchObject({ mode: "full" });
    expect((ui.nodes[0]!.props.concepts as Array<{ description?: string }>).some((concept) => concept.description)).toBe(true);
  });

  it("知识图显示讲解进度", () => {
    const scene = referenceSceneNodes(direction.scenes[0]!, content, components, [])!;
    expect(scene.board!.props).toMatchObject({ progress: 2 });
    expect(scene.partChanges.get("b1")).toEqual(
      expect.arrayContaining([
        { part: "reference-scene-1#progress-1", action: "hide", sentence: 0, group: 0 },
        { part: "reference-scene-1#progress-2", action: "hide", sentence: 0, group: 0 },
        { part: "reference-scene-1#progress-1", action: "show", sentence: 0, group: 0 },
      ])
    );
    expect(scene.partChanges.get("b2")).toEqual(
      expect.arrayContaining([
        { part: "reference-scene-1#progress-1", action: "hide", sentence: 0, group: 0 },
        { part: "reference-scene-1#progress-2", action: "show", sentence: 0, group: 0 },
      ])
    );
  });

  it("首拍聚焦第一个点名概念与邻居", () => {
    const scene = referenceSceneNodes(direction.scenes[0]!, content, components, [])!;
    expect(scene.spotlight.get("b1")).toEqual(
      expect.arrayContaining(["reference-scene-1#e-a", "reference-scene-1#e-b", "reference-scene-1#r-r1"])
    );
  });

  it("中间拍聚焦当前概念与邻居", () => {
    const three = {
      scenes: [
        {
          id: "scene-1",
          beats: [
            { ...direction.scenes[0]!.beats[0]!, visual: { reference: true, emphasisRefs: [] } },
            { ...direction.scenes[0]!.beats[1]!, id: "b2", visual: { reference: true, emphasisRefs: ["b"] } },
            { ...direction.scenes[0]!.beats[1]!, id: "b3", visual: { reference: true, emphasisRefs: [] } },
          ],
        },
      ],
    } as unknown as DirectionPlan;
    const scene = referenceSceneNodes(three.scenes[0]!, content, components, [])!;
    expect(scene.spotlight.get("b2")).toEqual(
      expect.arrayContaining(["reference-scene-1#e-b", "reference-scene-1#e-a", "reference-scene-1#r-r1"])
    );
    expect(scene.spotlight.get("b3")).toEqual(
      expect.arrayContaining(["reference-scene-1#e-a", "reference-scene-1#e-b", "reference-scene-1#r-r1"])
    );
  });

  it("节点按概念逐拍出现", () => {
    const scene = referenceSceneNodes(direction.scenes[0]!, content, components, [])!;
    expect(scene.partChanges.get("b1")).toEqual(
      expect.arrayContaining([
        { part: "reference-scene-1#r-r1", action: "hide", sentence: 0, group: 0 },
        { part: "reference-scene-1#e-a", action: "show", sentence: 0, group: 0 },
      ])
    );
    expect(scene.partChanges.get("b2")).toEqual(
      expect.arrayContaining([
        { part: "reference-scene-1#e-b", action: "show", sentence: 0, group: 0 },
        { part: "reference-scene-1#r-r1", action: "show", sentence: 0, group: 0 },
      ])
    );
  });
});
