import { describe, expect, it } from "vitest";
import { resolveMode, resolvePresentation, usesAnswerWorkflow } from "../src/mode";

describe("run mode", () => {
  it("问题缺省 lesson，文档缺省 summarize", () => {
    expect(resolveMode({})).toBe("lesson");
    expect(resolveMode({ document: { id: "d", text: "x", format: "text" } })).toBe("summarize");
  });

  it("answer / summarize 缺省文本，其余缺省视觉", () => {
    expect(resolvePresentation({ mode: "answer" })).toBe("text");
    expect(resolvePresentation({ document: { id: "d", text: "x", format: "text" } })).toBe("text");
    expect(resolvePresentation({ mode: "solve" })).toBe("visual");
  });

  it("auto 按 mode 和措辞选媒介", () => {
    expect(resolvePresentation({ mode: "solve", presentation: "auto" })).toBe("text");
    expect(resolvePresentation({ mode: "solve", presentation: "auto", question: "一步步演示" })).toBe("visual");
    expect(resolvePresentation({ mode: "lesson", presentation: "auto", question: "不要动画" })).toBe("text");
    expect(resolvePresentation({ mode: "solve", presentation: "visual", question: "只给答案" })).toBe("visual");
  });

  it("auto 的解题答案走 answer workflow", () => {
    expect(usesAnswerWorkflow({ mode: "solve", presentation: "auto", question: "只给答案" })).toBe(true);
    expect(usesAnswerWorkflow({ mode: "solve", presentation: "auto", question: "一步步演示" })).toBe(false);
  });

  it("只有文本 answer / summarize 走 answer workflow", () => {
    expect(usesAnswerWorkflow({ mode: "answer" })).toBe(true);
    expect(usesAnswerWorkflow({ document: { id: "d", text: "x", format: "text" } })).toBe(true);
    expect(usesAnswerWorkflow({ mode: "summarize", presentation: "visual" })).toBe(false);
    expect(usesAnswerWorkflow({ mode: "explain" })).toBe(false);
  });
});
