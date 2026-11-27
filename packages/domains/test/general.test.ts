import { describe, expect, it } from "vitest";
import { generalDomainPack } from "../src/index";

describe("general DomainPack", () => {
  it("无求解器，默认 flow 累积", () => {
    expect(generalDomainPack.id).toBe("general");
    expect(generalDomainPack.semantic).toBeUndefined();
    expect(generalDomainPack.composition.layout?.default.template).toBe("flow");
    expect(generalDomainPack.composition.layout?.rules?.some((r) => r.when.hasFormula)).toBe(true);
  });
});

describe("general 要点卡片（visual.steps）", () => {
  it("direction 声明 visual.steps", () => {
    expect(generalDomainPack.direction.visualCapabilities).toContain("visual.steps");
  });

  it("多句转 steps，单句退回文本", () => {
    const compose = generalDomainPack.composition.composeProps!;
    const multi = { narration: { text: "甲。乙。", sentences: ["甲", "乙"] } } as never;
    expect(compose(multi, "steps")).toEqual({ items: ["甲", "乙"] });
    const single = { narration: { text: "甲。", sentences: ["甲"] } } as never;
    expect(compose(single, "steps")).toBeUndefined();
    // 非 steps 组件不接管
    expect(compose(multi, "text")).toBeUndefined();
  });

  it("steps 用步骤引导词作标题并去掉首句重复", () => {
    const compose = generalDomainPack.composition.composeProps!;
    const beat = {
      contentStepRef: "s",
      heading: "分析 1",
      narration: { text: "应用示例：甲。乙。", sentences: ["应用示例：甲", "乙"] },
    } as never;
    const context = { contentModel: { steps: [{ id: "s", kind: "reason", description: "应用示例：甲。乙。" }] } } as never;
    expect(compose(beat, "steps", undefined, context)).toEqual({ title: "应用示例", items: ["甲", "乙"] });
  });

  it("结论用 beat heading 作标题", () => {
    const compose = generalDomainPack.composition.composeProps!;
    const beat = {
      contentStepRef: "s",
      heading: "结论",
      narration: { text: "甲。乙。", sentences: ["甲", "乙"] },
    } as never;
    const context = { contentModel: { steps: [{ id: "s", kind: "conclusion", description: "甲是：乙。" }] } } as never;
    expect(compose(beat, "steps", undefined, context)).toEqual({ title: "结论", items: ["甲", "乙"] });
  });
});

describe("general 知识点（概念关系）", () => {
  it("知识点交给 composition 的知识卡片", () => {
    const compose = generalDomainPack.composition.composeProps!;
    const beat = { id: "b", contentStepRef: "step-relations", narration: { text: "甲导致乙。", sentences: ["甲导致乙。"] } } as never;
    expect(compose(beat, "steps")).toBeUndefined();
  });

  it("讲解策略声明先介绍知识点", () => {
    expect(generalDomainPack.direction.introduceKnowledge).toBe(true);
  });
});
