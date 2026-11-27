import { describe, expect, it } from "vitest";
import type { KnowledgePack, SourceBundle } from "@aniany/contracts";
import { defineContentModelStage } from "../src/content-model";
import { segmentSource } from "../src/segment";

const QUESTION = "关于本案处理，下列选项正确的是? A 可由院长决定启动再审 B 应另行组成合议庭进行审理";

function source(): SourceBundle {
  return { id: "src", request: { question: QUESTION, language: "zh" }, assets: [], readings: [], spans: segmentSource(QUESTION, { kind: "question" }), diagnostics: [] };
}

function knowledge(assessments: KnowledgePack["assessments"]): KnowledgePack {
  return {
    id: "kp",
    concepts: [],
    claims: [],
    relations: [],
    uncertainties: [],
    frame: { intent: "solve", contentKind: "procedural", audience: { language: "zh" }, depth: "standard", requiredCapabilities: [] },
    conclusion: { answer: "B", explanation: ["理由一", "理由二"] },
    ...(assessments ? { assessments } : {}),
    modelProvenance: { provider: "t", model: "t", promptVersion: "1" },
  };
}

describe("content-model：知识点步骤（只给事实，讲不讲由 direction 决定）", () => {
  const withRelations = (): KnowledgePack => ({
    ...knowledge(undefined),
    concepts: [
      { id: "c1", term: "审判监督程序", definition: "依法重新审判的程序" },
      { id: "c2", term: "另行组成合议庭" },
    ],
    relations: [
      { id: "r1", kind: "requires", fromRef: "c1", toRef: "c2" },
      { id: "r2", kind: "mentions", fromRef: "c1", toRef: "not-a-concept" },
    ],
  });

  it("有概念关系时给出知识点步骤", async () => {
    const out = await defineContentModelStage().execute(undefined as never, { knowledge: withRelations(), source: source() });
    if (out.status !== "succeeded") throw new Error("失败");
    const [first, ...rest] = out.output.steps!;
    expect(first).toEqual({ id: "step-relations", kind: "knowledge", relationRefs: ["r1"] });
    expect(rest.map((s) => s.id)).toEqual(["step-given", "step-reason-1", "step-reason-2", "step-conclusion"]);
    // 概念定义来自 knowledge，随实体带下去（不额外生成）。
    expect(out.output.entities[0]).toEqual({ id: "c1", kind: "concept", label: "审判监督程序", description: "依法重新审判的程序" });
  });

  it("没有概念间关系时不给", async () => {
    const out = await defineContentModelStage().execute(undefined as never, { knowledge: knowledge(undefined), source: source() });
    if (out.status !== "succeeded") throw new Error("失败");
    expect(out.output.steps!.some((s) => s.kind === "knowledge")).toBe(false);
  });
});

describe("content-model：逐项评判 → 带锚点的步骤", () => {
  it("按原文顺序生成步骤，结论在最后", async () => {
    const out = await defineContentModelStage().execute(undefined as never, {
      knowledge: knowledge([
        { spanId: "opt-B", verdict: "correct", quote: "另行组成合议庭", reason: "再审应另行组成合议庭" },
        { spanId: "opt-A", verdict: "incorrect", quote: "院长决定", reason: "应提交审判委员会讨论决定" },
      ]),
      source: source(),
    });
    if (out.status !== "succeeded") throw new Error("失败");
    const steps = out.output.steps!;
    expect(steps.map((s) => s.id)).toEqual(["step-opt-A", "step-opt-B", "step-conclusion"]);
    expect(steps[0]).toMatchObject({ kind: "assessment", verdict: "incorrect", subject: "A", description: "应提交审判委员会讨论决定" });
    expect(steps[0]!.title).toBeUndefined();
    const b = source().spans!.find((s) => s.id === "opt-B")!;
    const ref = steps[1]!.refs![0]!;
    expect(b.text.slice(ref.start, ref.end)).toBe("另行组成合议庭");
    // 结论步骤：讨论对象是答案，内容是判为正确的选项理由。
    expect(steps[2]).toEqual({ id: "step-conclusion", kind: "conclusion", subject: "B", description: "再审应另行组成合议庭" });
    expect(out.output.material!.map((m) => [m.id, m.kind, m.label])).toEqual([["stem", "stem", undefined], ["opt-A", "option", "A"], ["opt-B", "option", "B"]]);
    expect(out.diagnostics).toEqual([]);
  });

  it("引用原话对不上原文：降级为整段并把诊断带出", async () => {
    const out = await defineContentModelStage().execute(undefined as never, {
      knowledge: knowledge([{ spanId: "opt-A", verdict: "incorrect", quote: "原文里没有", reason: "理由" }]),
      source: source(),
    });
    if (out.status !== "succeeded") throw new Error("失败");
    expect(out.output.steps![0]!.refs![0]).toMatchObject({ spanId: "opt-A", exact: false });
    expect(out.diagnostics.map((d) => d.code)).toEqual(["ANCHOR_QUOTE_NOT_FOUND", "CONTENT_OPTION_UNASSESSED"]);
  });

  it("关键条件插在理由之前", async () => {
    const plain = "为什么天空是蓝色的？因为大气散射。";
    const src: SourceBundle = { ...source(), request: { question: plain, language: "zh" }, spans: segmentSource(plain, { kind: "question" }) };
    const out = await defineContentModelStage().execute(undefined as never, {
      knowledge: knowledge([{ spanId: "stem-2", verdict: "key", quote: "大气散射", reason: "散射决定颜色" }]),
      source: src,
    });
    if (out.status !== "succeeded") throw new Error("失败");
    expect(out.output.steps!.map((s) => s.id)).toEqual(["step-given", "step-stem-2", "step-reason-1", "step-reason-2", "step-conclusion"]);
    // 分句里的锚点换算到题干整段；讲解材料只含块（无分句）。
    const material = out.output.material!;
    expect(material.map((b) => b.id)).toEqual(["stem"]);
    const ref = out.output.steps![1]!.refs![0]!;
    expect(ref.spanId).toBe("stem");
    expect(material[0]!.text.slice(ref.start, ref.end)).toBe("大气散射");
  });

  it("漏判选项仍讲解并记诊断", async () => {
    const out = await defineContentModelStage().execute(undefined as never, {
      knowledge: knowledge([{ spanId: "opt-B", verdict: "correct", quote: "另行组成合议庭", reason: "理由" }]),
      source: source(),
    });
    if (out.status !== "succeeded") throw new Error("失败");
    expect(out.output.steps!.map((s) => s.id)).toEqual(["step-opt-B", "step-conclusion"]);
    expect(out.diagnostics.map((d) => [d.code, d.targetRef])).toEqual([["CONTENT_OPTION_UNASSESSED", "opt-A"]]);
  });

  it("解答题：读题 + 理由 + 结论", async () => {
    const out = await defineContentModelStage().execute(undefined as never, { knowledge: knowledge(undefined), source: source() });
    if (out.status !== "succeeded") throw new Error("失败");
    expect(out.output.steps!.map((s) => s.kind)).toEqual(["given", "reason", "reason", "conclusion"]);
    expect(out.output.steps![0]).toEqual({ id: "step-given", kind: "given" });
    expect(out.output.steps!.at(-1)).toEqual({ id: "step-conclusion", kind: "conclusion", description: "B" });
    expect(out.output.material!.map((m) => m.id)).toEqual(["stem", "opt-A", "opt-B"]);
  });

  it("非解答题不加题目步骤", async () => {
    const explain = { ...knowledge(undefined), frame: { ...knowledge(undefined).frame, intent: "explain" as const } };
    const out = await defineContentModelStage().execute(undefined as never, { knowledge: explain, source: source() });
    if (out.status !== "succeeded") throw new Error("失败");
    expect(out.output.steps!.map((s) => s.kind)).toEqual(["reason", "reason", "conclusion"]);
    expect(out.output.material).toBeUndefined();
  });
});

describe("content-model：步骤的支撑主张（claimRefs）", () => {
  const claim = (id: string, evidenceRefs: string[]) => ({ id, text: id, evidenceRefs, confidence: "high" as const, verification: "verified" as const, modality: "text" as const });

  it("评判只取落在选项上的主张", async () => {
    const kp: KnowledgePack = {
      ...knowledge([
        { spanId: "opt-B", verdict: "correct", quote: "另行组成合议庭", reason: "再审应另行组成合议庭" },
        { spanId: "opt-A", verdict: "incorrect", quote: "院长决定", reason: "应提交审判委员会讨论决定" },
      ]),
      claims: [claim("k1", ["opt-B"]), claim("k2", ["opt-A"]), claim("k3", ["stem"])],
    };
    const out = await defineContentModelStage().execute(undefined as never, { knowledge: kp, source: source() });
    if (out.status !== "succeeded") throw new Error("失败");
    const byId = new Map(out.output.steps!.map((s) => [s.id, s.claimRefs]));
    expect(byId.get("step-opt-A")).toEqual(["k2"]);
    expect(byId.get("step-opt-B")).toEqual(["k1"]);
    expect(byId.get("step-conclusion")).toEqual(["k1"]);
  });

  it("理由步骤没有确定主张时不填", async () => {
    const kp: KnowledgePack = { ...knowledge(undefined), claims: [claim("k1", [])] };
    const out = await defineContentModelStage().execute(undefined as never, { knowledge: kp, source: source() });
    if (out.status !== "succeeded") throw new Error("失败");
    expect(out.output.steps!.filter((s) => s.kind === "reason").every((s) => s.claimRefs === undefined)).toBe(true);
  });
});

describe("content-model：结论理由与推导步骤的依据主张（模型标出）", () => {
  const claim = (id: string) => ({ id, text: id, evidenceRefs: [], confidence: "high" as const, verification: "verified" as const, modality: "text" as const });
  const plain = "为什么天空是蓝色的？因为大气散射。";
  const plainSource = (): SourceBundle => ({ id: "src", request: { question: plain, language: "zh" }, assets: [], readings: [], spans: [], diagnostics: [] });

  it("理由按 claimRefs 带主张", async () => {
    const kp: KnowledgePack = {
      ...knowledge(undefined),
      frame: { ...knowledge(undefined).frame, intent: "explain" },
      claims: [claim("k1"), claim("k2")],
      conclusion: { answer: "瑞利散射", explanation: ["理由一", "理由二", "理由三"], explanationClaimRefs: [["k1"], ["k2", "ghost"]] },
    };
    const out = await defineContentModelStage().execute(undefined as never, { knowledge: kp, source: plainSource() });
    if (out.status !== "succeeded") throw new Error("失败");
    const byId = new Map(out.output.steps!.map((s) => [s.id, s.claimRefs]));
    expect(byId.get("step-reason-1")).toEqual(["k1"]);
    expect(byId.get("step-reason-2")).toEqual(["k2"]);
    expect(byId.get("step-reason-3")).toBeUndefined();
    // 结论由理由推出：支撑主张是理由标出的主张之和（去重）。
    expect(byId.get("step-conclusion")).toEqual(["k1", "k2"]);
    expect(out.diagnostics.filter((d) => d.code === "CONTENT_UNKNOWN_CLAIM_REF").map((d) => d.targetRef)).toEqual(["step-reason-2"]);
  });

  it("explanationUnits 替换理由并复用 id", async () => {
    const kp: KnowledgePack = {
      ...knowledge(undefined),
      frame: { ...knowledge(undefined).frame, intent: "explain" },
      claims: [claim("k1"), claim("k2")],
      conclusion: { answer: "结论", explanation: ["旧一", "旧二"], explanationClaimRefs: [["k1"], ["k2"]] },
      explanationUnits: [
        { id: "u1", text: "新一", claimRefs: ["k1"], relationRefs: [] },
        { id: "u2", text: "新二", claimRefs: ["k2"], relationRefs: [] },
      ],
    };
    const out = await defineContentModelStage().execute(undefined as never, { knowledge: kp, source: plainSource() });
    if (out.status !== "succeeded") throw new Error("失败");
    const reasons = out.output.steps!.filter((step) => step.kind === "reason");
    expect(reasons.map((step) => step.id)).toEqual(["step-reason-1", "step-reason-2"]);
    expect(reasons.map((step) => step.description)).toEqual(["新一", "新二"]);
  });

  it("推导步骤带上推导阶段标出的主张", async () => {
    const kp: KnowledgePack = { ...knowledge(undefined), claims: [claim("k1")], conclusion: { answer: "19.6 m" } };
    const derivation = { schemaVersion: "derivation-bundle/1" as const, id: "db", sections: [{ id: "sec-1", title: "下落距离", steps: [{ latex: "s=\\frac{1}{2}gt^2", say: "位移", claimRefs: ["k1"] }, { latex: "s=19.6", say: "代入" }] }] };
    const out = await defineContentModelStage().execute(undefined as never, { knowledge: kp, source: source(), derivation });
    if (out.status !== "succeeded") throw new Error("失败");
    const steps = out.output.steps!.filter((s) => s.kind === "derivation");
    expect(steps.map((s) => s.claimRefs)).toEqual([["k1"], undefined]);
  });
});

describe("content-model：结构化版式意图", () => {
  it("透传旧产物的 knowledge.layout", async () => {
    const out = await defineContentModelStage().execute(undefined as never, {
      knowledge: { ...knowledge(undefined), layout: "timeline" },
      source: source(),
    });
    if (out.status !== "succeeded") throw new Error("失败");
    expect(out.output.layout).toBe("timeline");
  });

  it("无 layout 时从问题取版式", async () => {
    const tableSource: SourceBundle = {
      ...source(),
      request: { question: "请用表格对比 A 和 B 的差异", language: "zh" },
    };
    const out = await defineContentModelStage().execute(undefined as never, {
      knowledge: knowledge(undefined),
      source: tableSource,
    });
    if (out.status !== "succeeded") throw new Error("失败");
    expect(out.output.layout).toBe("table");
  });
});

describe("content-model：坐标事实绑定到内容步骤", () => {
  const plot = { kind: "numberline" as const, label: "x > 2", intervals: [{ from: 2, fromClosed: false }] };

  it("attach 缺省挂到结论步骤", async () => {
    const out = await defineContentModelStage().execute(undefined as never, {
      knowledge: { ...knowledge(undefined), plots: [plot] },
      source: source(),
    });
    if (out.status !== "succeeded") throw new Error("失败");
    expect(out.output.plots).toEqual([{ ...plot, id: "plot-1", stepRef: "step-conclusion" }]);
  });

  it("spanId 挂到关键条件评判步骤", async () => {
    const plain = "为什么天空是蓝色的？因为大气散射。";
    const src: SourceBundle = { ...source(), request: { question: plain, language: "zh" }, spans: segmentSource(plain, { kind: "question" }) };
    const kp: KnowledgePack = {
      ...knowledge([{ spanId: "stem-2", verdict: "key", quote: "大气散射", reason: "散射决定颜色" }]),
      plots: [{ ...plot, spanId: "stem-2" }],
    };
    const out = await defineContentModelStage().execute(undefined as never, { knowledge: kp, source: src });
    if (out.status !== "succeeded") throw new Error("失败");
    expect(out.output.plots).toEqual([{ ...plot, id: "plot-1", stepRef: "step-stem-2" }]);
    expect(out.diagnostics).toEqual([]);
  });

  it("spanId 找不到时退回结论并记诊断", async () => {
    const kp: KnowledgePack = { ...knowledge(undefined), plots: [{ ...plot, spanId: "missing" }] };
    const out = await defineContentModelStage().execute(undefined as never, { knowledge: kp, source: source() });
    if (out.status !== "succeeded") throw new Error("失败");
    expect(out.output.plots?.[0]).toMatchObject({ stepRef: "step-conclusion" });
    expect(out.diagnostics.map((d) => d.code)).toContain("PLOT_UNKNOWN_SPAN");
  });

  it("attach=last 挂到最后一步", async () => {
    const kp: KnowledgePack = {
      ...knowledge(undefined),
      claims: [{ id: "k1", text: "理由", evidenceRefs: [], confidence: "high", verification: "verified", modality: "text" }],
      conclusion: undefined,
      plots: [{ ...plot, attach: "last" as const }],
    };
    const out = await defineContentModelStage().execute(undefined as never, { knowledge: kp, source: source() });
    if (out.status !== "succeeded") throw new Error("失败");
    expect(out.output.steps?.at(-1)?.id).toBe("step-k1");
    expect(out.output.plots?.[0]).toMatchObject({ id: "plot-1", stepRef: "step-k1" });
  });
});

describe("content-model：几何事实绑定到内容步骤", () => {
  const shape = {
    viewBox: { width: 400, height: 300 },
    points: [
      { id: "A", x: 40, y: 40 },
      { id: "B", x: 340, y: 40 },
    ],
    segments: [{ from: "A", to: "B" }],
  };

  it("attach 缺省挂到结论步骤", async () => {
    const out = await defineContentModelStage().execute(undefined as never, {
      knowledge: { ...knowledge(undefined), geometry: [shape] },
      source: source(),
    });
    if (out.status !== "succeeded") throw new Error("失败");
    expect(out.output.geometry).toEqual([{ ...shape, id: "geometry-1", stepRef: "step-conclusion" }]);
  });

  it("attach=last 挂到最后一步", async () => {
    const kp: KnowledgePack = {
      ...knowledge(undefined),
      claims: [{ id: "k1", text: "理由", evidenceRefs: [], confidence: "high", verification: "verified", modality: "text" }],
      conclusion: undefined,
      geometry: [{ ...shape, attach: "last" as const }],
    };
    const out = await defineContentModelStage().execute(undefined as never, { knowledge: kp, source: source() });
    if (out.status !== "succeeded") throw new Error("失败");
    expect(out.output.geometry?.[0]).toMatchObject({ id: "geometry-1", stepRef: "step-k1" });
  });
});
