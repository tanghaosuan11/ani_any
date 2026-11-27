import { describe, expect, it } from "vitest";
import type { ContentModel, DirectionPlan } from "@aniany/contracts";
import { sceneAssignmentInteraction } from "../src/composition-assignment";

const contentModel = {
  entities: [
    { id: "a", kind: "concept", label: "甲", description: "甲的定义" },
    { id: "b", kind: "concept", label: "乙", description: "乙的定义" },
    { id: "c", kind: "concept", label: "丙", description: "丙的定义" },
  ],
} as unknown as ContentModel;

const intent = {
  id: "ii-beat-1-match",
  beatRef: "beat-1",
  purpose: "guided-practice",
  learnerAction: "choose",
  targetRefs: ["a", "b", "c"],
  requiredCapabilities: ["interaction.match"],
};

function scene(): DirectionPlan["scenes"][number] {
  return {
    id: "scene-1",
    role: "summarize",
    beats: [
      {
        id: "beat-1",
        contentStepRef: "s1",
        visual: { requiredCapabilities: ["visual.text"], preferredCapabilities: [], emphasisRefs: [] },
        interactionIntents: [intent],
        narration: { text: "配对", sentences: ["配对"], claimRefs: [], semanticRefs: [] },
      },
    ],
  } as unknown as DirectionPlan["scenes"][number];
}

describe("配对绑定", () => {
  it("概念定义写成 items / targets，目标顺序打散", () => {
    const notes: string[] = [];
    const match = sceneAssignmentInteraction(scene(), contentModel, notes);
    expect(match).toMatchObject({
      id: "ii-beat-1-match",
      kind: "match",
      items: [
        { id: "a", label: "甲" },
        { id: "b", label: "乙" },
        { id: "c", label: "丙" },
      ],
      targets: [
        { id: "c-definition", label: "丙的定义" },
        { id: "b-definition", label: "乙的定义" },
        { id: "a-definition", label: "甲的定义" },
      ],
      correct: { a: "a-definition", b: "b-definition", c: "c-definition" },
      label: "配对概念与定义",
      pauseBeat: "beat-1",
    });
    expect(notes).toEqual([]);
  });

  it("概念不足 3 个时不生成", () => {
    const notes: string[] = [];
    const few = { entities: contentModel.entities!.slice(0, 2) } as unknown as ContentModel;
    expect(sceneAssignmentInteraction(scene(), few, notes)).toBeUndefined();
    expect(notes[0]).toContain("不足 3 个");
  });

  it("drag 模式生成拖拽并带拖拽提示", () => {
    const scenePlan = scene();
    scenePlan.beats[0]!.interactionIntents = [
      {
        ...intent,
        id: "ii-beat-1-drag",
        purpose: "guided-practice" as const,
        learnerAction: "drag" as const,
        requiredCapabilities: ["interaction.drag"],
      },
    ];
    const drag = sceneAssignmentInteraction(scenePlan, contentModel, []);
    expect(drag?.kind).toBe("drag");
    expect(drag?.label).toBe("拖动概念到定义");
  });

  it("英文讲解用英文提示", () => {
    expect(sceneAssignmentInteraction(scene(), contentModel, [], "en")?.label).toBe("Match concepts and definitions");
  });
});
