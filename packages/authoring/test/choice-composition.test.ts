import { describe, expect, it } from "vitest";
import type { ContentModel, DirectionPlan } from "@aniany/contracts";
import { sceneChoiceInteraction } from "../src/composition-choice";

const contentModel = {
  material: [
    { id: "stem", kind: "stem", text: "题干" },
    { id: "a", kind: "option", label: "A", text: "甲" },
    { id: "b", kind: "option", label: "B", text: "乙" },
  ],
} as unknown as ContentModel;

const intent = {
  id: "ii-beat-stem-choice",
  beatRef: "beat-stem",
  purpose: "check-understanding",
  learnerAction: "choose",
  targetRefs: ["a", "b"],
  requiredCapabilities: ["interaction.choice"],
};

function sceneWith(annotations: Array<{ meaning: string; spanId: string }>): DirectionPlan["scenes"][number] {
  return {
    id: "scene-2",
    role: "develop",
    beats: [
      {
        id: "beat-stem",
        contentStepRef: "s1",
        visual: { requiredCapabilities: [], preferredCapabilities: [], emphasisRefs: [] },
        interactionIntents: [intent],
        narration: { text: "题干", sentences: ["题干"], claimRefs: [], semanticRefs: [] },
      },
      {
        id: "beat-answer",
        contentStepRef: "s2",
        visual: {
          requiredCapabilities: [],
          preferredCapabilities: [],
          emphasisRefs: [],
          annotations: annotations.map((annotation) => ({
            meaning: annotation.meaning,
            anchor: { spanId: annotation.spanId, start: 0, end: 1, exact: true },
          })),
        },
        interactionIntents: [],
        narration: { text: "答案", sentences: ["答案"], claimRefs: [], semanticRefs: [] },
      },
    ],
  } as unknown as DirectionPlan["scenes"][number];
}

describe("选择题绑定", () => {
  it("选项与正确项写进场景交互", () => {
    const notes: string[] = [];
    const choice = sceneChoiceInteraction(sceneWith([{ meaning: "answer", spanId: "b" }]), contentModel, "board-1", notes);
    expect(choice).toEqual({
      id: "ii-beat-stem-choice",
      kind: "choice",
      options: [
        { id: "a", nodeId: "board-1", part: "a" },
        { id: "b", nodeId: "board-1", part: "b" },
      ],
      correct: ["b"],
      multiple: false,
      pauseBeat: "beat-stem",
    });
    expect(notes).toEqual([]);
  });

  it("多个正确项标记为多选", () => {
    const choice = sceneChoiceInteraction(
      sceneWith([
        { meaning: "answer", spanId: "a" },
        { meaning: "answer", spanId: "b" },
      ]),
      contentModel,
      "board-1",
      []
    );
    expect(choice?.multiple).toBe(true);
    expect(choice?.correct).toEqual(["a", "b"]);
  });

  it("没有正确标注时不生成", () => {
    const notes: string[] = [];
    expect(sceneChoiceInteraction(sceneWith([]), contentModel, "board-1", notes)).toBeUndefined();
    expect(notes[0]).toContain("没有正确选项标注");
  });

  it("没有作答意图时不生成", () => {
    const scene = sceneWith([{ meaning: "answer", spanId: "b" }]);
    scene.beats[0]!.interactionIntents = [];
    expect(sceneChoiceInteraction(scene, contentModel, "board-1", [])).toBeUndefined();
  });
});
