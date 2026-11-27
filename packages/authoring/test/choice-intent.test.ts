import { describe, expect, it } from "vitest";
import type { ContentModel } from "@aniany/contracts";
import { choiceIntent } from "../src/direction-expression";

const contentModel = {
  frame: { intent: "solve" },
  material: [
    { id: "stem", kind: "stem", text: "题干" },
    { id: "a", kind: "option", label: "A", text: "甲" },
    { id: "b", kind: "option", label: "B", text: "乙" },
  ],
  steps: [
    {
      id: "s1",
      kind: "assessment",
      verdict: "correct",
      refs: [{ spanId: "b", start: 0, end: 1, exact: true }],
    },
  ],
} as unknown as ContentModel;

const gateWith = { has: (id: string) => id === "interaction.choice", diagnostics: () => [] };
const gateWithout = { has: () => false, diagnostics: () => [] };

describe("选择题意图", () => {
  it("选项与正确项齐备时产出意图", () => {
    expect(choiceIntent("beat-1", contentModel, gateWith)).toEqual({
      id: "ii-beat-1-choice",
      beatRef: "beat-1",
      purpose: "check-understanding",
      learnerAction: "choose",
      targetRefs: ["a", "b"],
      requiredCapabilities: ["interaction.choice"],
    });
  });

  it("能力未开启时不产出", () => {
    expect(choiceIntent("beat-1", contentModel, gateWithout)).toBeUndefined();
  });

  it("没有正确项时不产出", () => {
    const noCorrect = { ...contentModel, steps: [{ id: "s1", kind: "assessment", verdict: "incorrect", refs: [] }] } as unknown as ContentModel;
    expect(choiceIntent("beat-1", noCorrect, gateWith)).toBeUndefined();
  });

  it("不足两个选项时不产出", () => {
    const oneOption = { ...contentModel, material: [contentModel.material![0], contentModel.material![1]] } as unknown as ContentModel;
    expect(choiceIntent("beat-1", oneOption, gateWith)).toBeUndefined();
  });
});
