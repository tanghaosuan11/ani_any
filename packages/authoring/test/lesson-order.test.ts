import { describe, expect, it } from "vitest";
import type { ContentModel, LessonScript } from "@aniany/contracts";
import { goldenCases } from "../../../tests/fixtures/golden";
import { stepsInLessonOrder } from "../src/lesson-order";

const contentModel = goldenCases[0]!.contentModel;

const script: LessonScript = {
  schemaVersion: "lesson-script/1",
  id: "ls-1",
  contentModelRef: contentModel.id,
  beats: [
    { id: "b1", stepRef: "s3", narration: { text: "", sentences: [], claimRefs: [], semanticRefs: [] }, teaching: { emphasisRefs: [] }, interactionIntents: [] },
    { id: "b2", stepRef: "s1", narration: { text: "", sentences: [], claimRefs: [], semanticRefs: [] }, teaching: { emphasisRefs: [] }, interactionIntents: [] },
    { id: "b3", stepRef: "s3", narration: { text: "", sentences: [], claimRefs: [], semanticRefs: [] }, teaching: { emphasisRefs: [] }, interactionIntents: [] },
  ],
  diagnostics: [],
};

describe("stepsInLessonOrder", () => {
  it("按 Beat 首次出现顺序排列，并追加未出现的步骤", () => {
    const ordered = stepsInLessonOrder(contentModel, script).map((step) => step.id);
    expect(ordered.slice(0, 2)).toEqual(["s3", "s1"]);
    expect(ordered).toHaveLength((contentModel.steps ?? []).length);
  });

  it("没有 Lesson Script 时保持原顺序", () => {
    expect(stepsInLessonOrder(contentModel).map((step) => step.id)).toEqual((contentModel.steps ?? []).map((step) => step.id));
  });
});
