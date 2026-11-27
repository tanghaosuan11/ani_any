import { describe, expect, it } from "vitest";
import { LessonScriptSchema } from "../src/index";

const valid = {
  schemaVersion: "lesson-script/1",
  id: "ls-1",
  contentModelRef: "cm-1",
  beats: [
    {
      id: "b1",
      stepRef: "s1",
      sectionRef: "sec-1",
      heading: "移项",
      narration: {
        text: "两边同时减去 3。",
        sentences: ["两边同时减去 3。"],
        claimRefs: ["c1"],
        semanticRefs: ["e1"],
      },
      teaching: {
        salience: "key",
        emphasisRefs: ["e1"],
        annotations: [{ anchor: { spanId: "sp-1", start: 0, end: 2, exact: true }, meaning: "key" }],
        reference: true,
      },
      interactionIntents: [
        { id: "i1", purpose: "check-understanding", learnerAction: "choose", targetRefs: ["e1"] },
      ],
    },
  ],
  diagnostics: [],
};

describe("LessonScript 合同", () => {
  it("接受教学脚本字段", () => {
    const parsed = LessonScriptSchema.parse(valid);
    expect(parsed.beats[0]!.teaching.emphasisRefs).toEqual(["e1"]);
    expect(parsed.beats[0]!.interactionIntents[0]!.purpose).toBe("check-understanding");
  });

  it("丢弃 scenes / formula / requiredCapabilities", () => {
    const parsed = LessonScriptSchema.parse({
      ...valid,
      scenes: [{ id: "s1" }],
      beats: [
        {
          ...valid.beats[0],
          formula: "3x = 12",
          visual: { requiredCapabilities: ["visual.equation.transform"] },
          interactionIntents: [
            { id: "i1", purpose: "check-understanding", learnerAction: "choose", targetRefs: ["e1"], requiredCapabilities: ["interaction.choice"] },
          ],
        },
      ],
    });
    expect(parsed).not.toHaveProperty("scenes");
    expect(parsed.beats[0]).not.toHaveProperty("formula");
    expect(parsed.beats[0]).not.toHaveProperty("visual");
    expect(parsed.beats[0]!.interactionIntents[0]).not.toHaveProperty("requiredCapabilities");
  });

  it("缺少教学意图时拒绝", () => {
    const { teaching: _teaching, ...beat } = valid.beats[0]!;
    expect(LessonScriptSchema.safeParse({ ...valid, beats: [beat] }).success).toBe(false);
  });
});
