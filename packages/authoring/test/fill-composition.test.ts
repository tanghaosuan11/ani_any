import { describe, expect, it } from "vitest";
import type { ContentModel, DirectionPlan } from "@aniany/contracts";
import { sceneFillInteraction } from "../src/composition-fill";

const contentModel = { answer: { answer: "x = 2" } } as unknown as ContentModel;

const intent = {
  id: "ii-beat-1-fill",
  beatRef: "beat-1",
  purpose: "check-understanding",
  learnerAction: "input",
  targetRefs: ["x"],
  requiredCapabilities: ["interaction.fill"],
};

function scene(): DirectionPlan["scenes"][number] {
  return {
    id: "scene-1",
    role: "develop",
    beats: [
      {
        id: "beat-1",
        contentStepRef: "s1",
        visual: { requiredCapabilities: ["visual.text"], preferredCapabilities: [], emphasisRefs: [] },
        interactionIntents: [intent],
        narration: { text: "答案", sentences: ["答案"], claimRefs: [], semanticRefs: [] },
      },
    ],
  } as unknown as DirectionPlan["scenes"][number];
}

describe("填空绑定", () => {
  it("最终答案写成答案变体", () => {
    const notes: string[] = [];
    const fill = sceneFillInteraction(scene(), contentModel, notes);
    expect(fill).toEqual({
      id: "ii-beat-1-fill",
      kind: "fill",
      input: "number",
      answers: ["x = 2", "x=2", "2"],
      label: "最终答案",
      pauseBeat: "beat-1",
    });
    expect(notes).toEqual([]);
  });

  it("带单位的数值答案拆出单位", () => {
    const withUnit = { answer: { answer: "G = 10 N" } } as unknown as ContentModel;
    const fill = sceneFillInteraction(scene(), withUnit, []);
    expect(fill).toMatchObject({ input: "number", unit: "N" });
    expect(fill?.answers).toContain("10");
  });

  it("不认识的尾部不当作单位", () => {
    const expression = { answer: { answer: "2x" } } as unknown as ContentModel;
    const fill = sceneFillInteraction(scene(), expression, []);
    expect(fill?.input).toBe("text");
    expect(fill?.unit).toBeUndefined();
  });

  it("表达式答案打开符号键盘", () => {
    const expression = { answer: { answer: "x > 2" } } as unknown as ContentModel;
    expect(sceneFillInteraction(scene(), expression, [])).toMatchObject({ input: "text", keypad: true });
  });

  it("多个答案拆成多空", () => {
    const multi = {
      answer: {
        answer: "x = 3，y = 2",
        parts: [
          { label: "x", answer: "3" },
          { label: "y", answer: "2" },
        ],
      },
    } as unknown as ContentModel;
    const fill = sceneFillInteraction(scene(), multi, []);
    expect(fill).toMatchObject({
      kind: "fill",
      label: "最终答案",
      scoring: "partial",
      blanks: [
        { id: "blank-1", label: "x", input: "number", answers: ["3"] },
        { id: "blank-2", label: "y", input: "number", answers: ["2"] },
      ],
    });
  });

  it("从文本答案拆出多空", () => {
    const multi = { answer: { answer: "x = 3，y = 2" } } as unknown as ContentModel;
    const fill = sceneFillInteraction(scene(), multi, []);
    expect(fill?.blanks?.map((blank) => [blank.label, blank.answers])).toEqual([
      ["x", ["3"]],
      ["y", ["2"]],
    ]);
  });

  it("方程本身不误拆成多空", () => {
    const notes: string[] = [];
    const equations = { answer: { answer: "x + y = 5，x − y = 1" } } as unknown as ContentModel;
    expect(sceneFillInteraction(scene(), equations, notes)).toBeUndefined();
    expect(notes[0]).toContain("多个等号");
  });

  it("英文讲解用英文提示", () => {
    expect(sceneFillInteraction(scene(), contentModel, [], "en")?.label).toBe("Final answer");
  });

  it("没有答案时不生成", () => {
    const notes: string[] = [];
    expect(sceneFillInteraction(scene(), {} as ContentModel, notes)).toBeUndefined();
    expect(notes[0]).toContain("没有最终答案");
  });

  it("答案过长时不生成", () => {
    const long = { answer: { answer: "这是一段非常长的解释性答案，长度明显超过填空题可以接受的输入上限，不适合直接作为填空答案" } } as unknown as ContentModel;
    expect(sceneFillInteraction(scene(), long, [])).toBeUndefined();
  });
});
