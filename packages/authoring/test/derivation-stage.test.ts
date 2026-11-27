import { describe, expect, it } from "vitest";
import type { KnowledgePack, SourceBundle } from "@aniany/contracts";
import { ScriptedChatModel } from "@aniany/models";
import { defineDerivationStage, hasMultipleRelations, normalizeDerivation } from "../src/derivation";
import { looksLikeComputation } from "../src/question-signals";
import { segmentSource } from "../src/segment";

const SOLVE = "小球从静止下落 2 秒。求：下落距离；落地速度。";
const CHOICE = "下列说法正确的是? A 甲 B 乙";

function source(question: string): SourceBundle {
  return { id: "src", request: { question, language: "zh" }, assets: [], readings: [], spans: segmentSource(question, { kind: "question" }), diagnostics: [] };
}

function knowledge(intent: KnowledgePack["frame"]["intent"] = "solve"): KnowledgePack {
  return {
    id: "kp",
    concepts: [],
    claims: [],
    relations: [],
    uncertainties: [],
    frame: { intent, contentKind: "computed", audience: { language: "zh" }, depth: "standard", requiredCapabilities: [] },
    conclusion: { answer: "s=19.6 m，v=19.6 m/s", explanation: ["自由落体", "匀加速"] },
    modelProvenance: { provider: "t", model: "t", promptVersion: "1" },
  };
}

const draft = {
  sections: [
    { title: "下落距离", steps: [{ latex: "$s=\\frac{1}{2}gt^2$", say: "自由落体的位移随时间平方增长" }, { latex: "s=19.6", say: "代入时间得到距离" }] },
    { title: "落地速度", steps: [{ latex: "v=gt", say: "速度随时间均匀增加" }] },
  ],
};

describe("derivation 阶段：解答题逐行推导（可选增强）", () => {
  it("按小问推导，公式去掉 $", async () => {
    const out = await defineDerivationStage({ model: new ScriptedChatModel("fake", () => draft) }).execute(undefined as never, { source: source(SOLVE), knowledge: knowledge() });
    if (out.status !== "succeeded") throw new Error("应成功");
    expect(out.output.sections.map((s) => [s.id, s.title, s.steps.length])).toEqual([["sec-1", "下落距离", 2], ["sec-2", "落地速度", 1]]);
    expect(out.output.sections[0]!.steps[0]!.latex).toBe("s=\\frac{1}{2}gt^2");
    expect(out.diagnostics).toEqual([]);
  });

  it("不适用时跳过，不调用模型", async () => {
    let calls = 0;
    const model = new ScriptedChatModel("fake", () => (calls++, draft));
    const cases = [
      await defineDerivationStage().execute(undefined as never, { source: source(SOLVE), knowledge: knowledge() }),
      await defineDerivationStage({ model }).execute(undefined as never, { source: source(CHOICE), knowledge: knowledge() }),
      await defineDerivationStage({ model }).execute(undefined as never, { source: source(SOLVE), knowledge: knowledge("explain") }),
    ];
    for (const out of cases) {
      if (out.status !== "succeeded") throw new Error("应成功");
      expect(out.output.sections).toEqual([]);
      expect(out.diagnostics.map((d) => d.code)).toEqual(["DERIVATION_SKIPPED"]);
    }
    expect(calls).toBe(0);
  });

  it("没有计算信号的法律题不生成伪公式", async () => {
    expect(looksLikeComputation("合同撤销权在什么情况下消灭？")).toBe(false);
    expect(looksLikeComputation("叶某涉嫌飞车抢夺，下列哪一选项正确")).toBe(false);
    expect(looksLikeComputation("小球从静止下落 2 秒，求下落距离")).toBe(true);
    expect(looksLikeComputation("解方程 2x + 3 = 7")).toBe(true);
    let calls = 0;
    const model = new ScriptedChatModel("fake", () => (calls++, draft));
    const out = await defineDerivationStage({ model }).execute(undefined as never, {
      source: source("合同撤销权在什么情况下消灭？"),
      knowledge: knowledge(),
    });
    if (out.status !== "succeeded") throw new Error("应成功");
    expect(out.output.sections).toEqual([]);
    expect(out.diagnostics[0]!.message).toContain("计算 / 推导信号");
    expect(calls).toBe(0);
  });

  it("求解器解得出的题跳过模型推导；解不了的照常推导", async () => {
    let calls = 0;
    const model = new ScriptedChatModel("fake", () => (calls++, draft));
    const pack = (solves: boolean) => ({
      id: "solver",
      version: "1",
      semantic: { id: "s", version: "1", solve: () => ({ payload: null, steps: solves ? [{ formula: "x=2" }] : [] }) },
      direction: { id: "d", version: "1" },
      composition: { id: "c", version: "1" },
    });
    const skipped = await defineDerivationStage({ model, solvers: [pack(true)] }).execute(undefined as never, { source: source(SOLVE), knowledge: knowledge() });
    if (skipped.status !== "succeeded") throw new Error("应成功");
    expect(skipped.output.sections).toEqual([]);
    expect(skipped.diagnostics[0]!.message).toContain("求解器");
    expect(calls).toBe(0);
    const derived = await defineDerivationStage({ model, solvers: [pack(false)] }).execute(undefined as never, { source: source(SOLVE), knowledge: knowledge() });
    if (derived.status !== "succeeded") throw new Error("应成功");
    expect(derived.output.sections.length).toBeGreaterThan(0);
    expect(calls).toBe(1);
  });

  it("无可用步骤退空推导", async () => {
    const empty = { sections: [{ title: "空", steps: [{ latex: " ", say: "说明" }] }] };
    const out = await defineDerivationStage({ model: new ScriptedChatModel("fake", () => empty) }).execute(undefined as never, { source: source(SOLVE), knowledge: knowledge() });
    if (out.status !== "succeeded") throw new Error("应成功");
    expect(out.output.sections).toEqual([]);
    expect(out.diagnostics.map((d) => [d.code, d.severity])).toEqual([["DERIVATION_MODEL_FAILED", "warning"]]);
  });

  it("并排多式记警告，括号内不算", () => {
    expect(hasMultipleRelations("\\omega=\\sqrt{a}\\quad(x),\\qquad \\omega=\\sqrt{b}")).toBe(true);
    expect(hasMultipleRelations("v=gt=19.6")).toBe(true);
    expect(hasMultipleRelations("s=\\frac{1}{2}gt^2")).toBe(false);
    expect(hasMultipleRelations("\\sum_{i=1}^{n} x_i = 1")).toBe(false);
    const { diagnostics } = normalizeDerivation({ sections: [{ title: "甲", steps: [{ latex: "a=b=c", say: "连等" }] }] });
    expect(diagnostics.map((d) => d.code)).toEqual(["DERIVATION_LINE_MULTI"]);
  });

  it("丢弃残缺步骤，公式符号记警告", () => {
    const { sections, diagnostics } = normalizeDerivation({
      sections: [
        { title: "甲", steps: [{ latex: "x=1", say: "因为 x=1" }, { latex: "", say: "无公式" }] },
        { title: "乙", steps: [{ latex: "y=2", say: " " }] },
      ],
    });
    expect(sections.map((s) => [s.id, s.steps.length])).toEqual([["sec-1", 1]]);
    expect(diagnostics.map((d) => d.code)).toEqual(["DERIVATION_STEP_DROPPED", "DERIVATION_SAY_FORMULA", "DERIVATION_STEP_DROPPED", "DERIVATION_SECTION_DROPPED"]);
  });
});

describe("derivation：每步标出依据的主张", () => {
  it("claimRefs 保留在步骤上", async () => {
    let user = "";
    const kp: KnowledgePack = {
      ...knowledge(),
      claims: [{ id: "k1", text: "自由落体加速度为 g", evidenceRefs: [], confidence: "high", verification: "verified", modality: "text" }],
    };
    const cited = { sections: [{ title: "下落距离", steps: [{ latex: "s=\\frac{1}{2}gt^2", say: "位移随时间平方增长", claimRefs: ["k1"] }, { latex: "s=19.6", say: "代入得到距离" }] }] };
    const model = new ScriptedChatModel("fake", (request) => ((user = request.user), cited));
    const out = await defineDerivationStage({ model }).execute(undefined as never, { source: source(SOLVE), knowledge: kp });
    if (out.status !== "succeeded") throw new Error("失败");
    expect(JSON.parse(user).claims).toEqual([{ id: "k1", text: "自由落体加速度为 g" }]);
    expect(out.output.sections[0]!.steps.map((s) => s.claimRefs)).toEqual([["k1"], undefined]);
  });
});
