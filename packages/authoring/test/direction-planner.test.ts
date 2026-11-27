import { describe, expect, it } from "vitest";
import type { CapabilitySnapshot, ContentModel, DirectionPolicy } from "@aniany/contracts";
import { goldenCases } from "../../../tests/fixtures/golden";
import { annotationsOf, answerAnnotationsOf, classifyStep, direct, evaluatePlan, headingOf, narrationOf, planDirected, resolvePolicy, splitStep, traceDirection } from "../src/direction-planner";
import { messagesFor } from "../src/direction-messages";

const descriptor = (id: string, kind: "visual" | "interaction") => ({ id, kind, version: "1", summary: id, supports: [], refs: [], constraints: {}, platforms: ["web"] });

const capSnapshot: CapabilitySnapshot = {
  schemaVersion: "capability-snapshot/1",
  id: "cap",
  targetProfile: "web",
  visual: ["visual.text", "visual.equation.transform", "visual.diagram.circuit"].map((id) => descriptor(id, "visual")),
  interaction: ["interaction.choice", "interaction.reveal"].map((id) => descriptor(id, "interaction")),
  contentHash: "c",
};

describe("DirectionPolicy 解析", () => {
  it("无 policy 时用内置默认策略兜底", () => {
    const p = resolvePolicy(undefined);
    expect(p.roleRules.length).toBeGreaterThan(0);
    expect(p.defaultArc).toContain("verify");
    expect(p.arcs.solve).toEqual(["introduce", "develop", "verify"]);
  });

  it("policy 覆盖默认字段", () => {
    const p = resolvePolicy({ id: "x", version: "2", defaultArc: ["introduce", "develop"] });
    expect(p.id).toBe("x");
    expect(p.defaultArc).toEqual(["introduce", "develop"]);
  });
});

describe("classifyStep（Narrative 分类）", () => {
  const p = resolvePolicy(undefined);
  it("标题词表覆盖三个角色", () => {
    expect(classifyStep({ id: "s", title: "验证答案" }, p)).toBe("verify");
    expect(classifyStep({ id: "s", title: "观察方程" }, p)).toBe("introduce");
    expect(classifyStep({ id: "s", title: "移项" }, p)).toBe("develop");
  });
  it("按 kind 定角色，理由里的字眼不误判", () => {
    expect(classifyStep({ id: "s", kind: "assessment", verdict: "incorrect", description: "所以应当验证合同效力" }, p)).toBe("develop");
    expect(classifyStep({ id: "s", kind: "reason", description: "检查后得出结论" }, p)).toBe("develop");
    expect(classifyStep({ id: "s", kind: "knowledge", relationRefs: [] }, p)).toBe("introduce");
    expect(classifyStep({ id: "s", kind: "conclusion", description: "B" }, p)).toBe("summarize");
    expect(classifyStep({ id: "s", kind: "derivation", title: "验证", description: "代入原式" }, p)).toBe("verify");
  });
  it("「代入计算」不算 verify", () => {
    expect(classifyStep({ id: "s", title: "代入计算" }, p)).toBe("develop");
    expect(classifyStep({ id: "s", title: "代入原式" }, p)).toBe("verify");
  });
});

describe("splitStep（Beat 拆分，Step ≠ Beat）", () => {
  it("clauses 模式把推导步骤拆成多个子 beat", () => {
    const p = resolvePolicy({ id: "x", version: "1", beatSplitRules: [{ match: "移项|两边", mode: "clauses" }] });
    const parts = splitStep({ id: "s2", title: "移项", description: "两边同时减去 3，得到 2x = 4。" }, p);
    expect(parts).toEqual(["两边同时减去 3", "得到 2x = 4。"]);
  });

  it("transformOnly 不误拆普通理由", () => {
    const p = resolvePolicy({ id: "x", version: "1", beatSplitRules: [{ match: "合并", mode: "clauses", transformOnly: true }] });
    const reason = { id: "r", description: "两段路程合并，得到总路程。" };
    expect(splitStep(reason, p)).toEqual(["两段路程合并，得到总路程。"]);
    const solver = { ...reason, transform: { from: "a", to: "b", terms: [] } as never };
    expect(splitStep(solver, p)).toEqual(["两段路程合并", "得到总路程。"]);
  });

  it("无命中规则时 1 step → 1 beat", () => {
    const p = resolvePolicy(undefined);
    expect(splitStep({ id: "s", title: "移项", description: "2x = 4" }, p)).toEqual(["2x = 4"]);
  });
});

describe("direct 编排（四阶段）", () => {
  const c = goldenCases[0]!;

  it("solve 意图：一个场景连续演进（不频繁换幕）", () => {
    const plan = direct({ contentModel: c.contentModel, capability: capSnapshot, frame: c.contentModel.frame });
    expect(plan.scenes).toHaveLength(1);
    // 一个场景里仍覆盖全部步骤。
    const stepRefs = new Set(plan.scenes.flatMap((s) => s.beats.map((b) => b.contentStepRef)));
    for (const step of c.contentModel.steps ?? []) expect(stepRefs.has(step.id)).toBe(true);
  });

  it("verify 步骤带理解检查交互", () => {
    const plan = direct({ contentModel: c.contentModel, capability: capSnapshot, frame: c.contentModel.frame });
    const beats = plan.scenes.flatMap((s) => s.beats);
    expect(beats.some((b) => b.interactionIntents.length > 0)).toBe(true);
  });

  it("兜底 beat 也用领域视觉能力", () => {
    const policy: DirectionPolicy = { id: "circuit", version: "1", visualCapabilities: ["visual.diagram.circuit"] };
    const empty: ContentModel = {
      ...c.contentModel,
      steps: [],
      entities: [],
      target: undefined,
    };
    const plan = direct({ contentModel: empty, capability: capSnapshot, frame: { ...empty.frame, requiredCapabilities: [] }, policy });
    const beats = plan.scenes.flatMap((s) => s.beats);
    expect(beats).toHaveLength(1);
    expect(beats[0]!.visual.requiredCapabilities).toEqual(["visual.diagram.circuit"]);
  });

  it("能力按步骤结构与策略取，不读 frame", () => {
    const policy: DirectionPolicy = { id: "circuit", version: "1", visualCapabilities: ["visual.diagram.circuit"] };
    const model: ContentModel = {
      ...c.contentModel,
      steps: [
        { id: "s-f", title: "列式", description: "列出方程", formula: "x = 1" },
        { id: "s-t", title: "说明", description: "说明电路" },
      ],
    };
    const frame = { ...model.frame, requiredCapabilities: ["rotating_reference_frame"] };
    const plan = direct({ contentModel: model, capability: capSnapshot, frame, policy });
    const [formulaBeat, textBeat] = plan.scenes.flatMap((s) => s.beats);
    expect(formulaBeat!.visual.requiredCapabilities).toEqual(["visual.equation.transform"]);
    expect(textBeat!.visual.requiredCapabilities).toEqual(["visual.diagram.circuit"]);
    expect(plan.diagnostics.some((d) => d.code === "DIRECTION_UNSUPPORTED")).toBe(false);
  });

  it("开启物体场景时只加在理由拍", () => {
    const snapshot: CapabilitySnapshot = {
      ...capSnapshot,
      visual: [...capSnapshot.visual, descriptor("visual.steps", "visual"), descriptor("visual.objects", "visual")],
    };
    const model: ContentModel = {
      ...c.contentModel,
      kind: "procedural",
      entities: [],
      relations: [],
      steps: [
        { id: "s-reason", kind: "reason", description: "准备：一副牌，每人发 7 张。" },
        { id: "s-conclusion", kind: "conclusion", description: "先出完手牌者获胜。" },
      ],
    };
    const policy: DirectionPolicy = { id: "general", version: "1", visualCapabilities: ["visual.steps"], objectScenes: true };
    const plan = direct({ contentModel: model, capability: snapshot, frame: model.frame, policy });
    const byStep = new Map(plan.scenes.flatMap((scene) => scene.beats).map((beat) => [beat.contentStepRef, beat.visual.requiredCapabilities]));
    expect(byStep.get("s-reason")).toEqual(["visual.objects", "visual.steps"]);
    expect(byStep.get("s-conclusion")).toEqual(["visual.steps"]);
  });

  it("视觉规则按事实选图，优先于公式", () => {
    const snapshot: CapabilitySnapshot = {
      ...capSnapshot,
      visual: [...capSnapshot.visual, descriptor("visual.diagram.mechanics", "visual")],
    };
    const model: ContentModel = {
      ...c.contentModel,
      steps: [
        { id: "s-circuit", title: "画电路", description: "电池、电阻、灯泡串联" },
        { id: "s-force", title: "受力分析", description: "斜面上的物块", formula: "N = mg cosθ" },
        { id: "s-formula", title: "列式", description: "列出方程", formula: "x = 1" },
      ],
    };
    const policy: DirectionPolicy = {
      id: "physics",
      version: "1",
      visualCapabilities: ["visual.text"],
      visualRules: [
        { when: { match: "电路|电池|电阻" }, capabilities: ["visual.diagram.circuit"] },
        { when: { match: "受力|斜面|物块" }, capabilities: ["visual.diagram.mechanics"] },
      ],
    };
    const plan = direct({ contentModel: model, capability: snapshot, frame: model.frame, policy });
    const byStep = new Map(plan.scenes.flatMap((scene) => scene.beats).map((beat) => [beat.contentStepRef, beat.visual.requiredCapabilities]));
    expect(byStep.get("s-circuit")).toEqual(["visual.diagram.circuit"]);
    expect(byStep.get("s-force")).toEqual(["visual.diagram.mechanics"]);
    expect(byStep.get("s-formula")).toEqual(["visual.equation.transform"]);
  });

  it("快照外能力回退 visual.text 并记诊断", () => {
    const textOnly: CapabilitySnapshot = { ...capSnapshot, id: "cap-text", visual: [descriptor("visual.text", "visual")], interaction: [] };
    const plan = direct({ contentModel: c.contentModel, capability: textOnly, frame: c.contentModel.frame });
    const beats = plan.scenes.flatMap((s) => s.beats);
    expect(beats.every((b) => b.visual.requiredCapabilities.join() === "visual.text")).toBe(true);
    expect(beats.every((b) => b.interactionIntents.length === 0)).toBe(true);
    const unsupported = plan.diagnostics.filter((d) => d.code === "DIRECTION_UNSUPPORTED").map((d) => [d.targetRef, d.severity]);
    expect(unsupported).toEqual([
      ["visual.equation.transform", "warning"],
      ["interaction.choice", "warning"],
    ]);
  });

  it("一个 step 拆成多个 beat", () => {
    const policy: DirectionPolicy = { id: "p", version: "1", beatSplitRules: [{ match: "移项|两边", mode: "clauses" }] };
    const plan = direct({ contentModel: c.contentModel, capability: capSnapshot, frame: c.contentModel.frame, policy });
    const s2Beats = plan.scenes.flatMap((s) => s.beats).filter((b) => b.contentStepRef === "s2");
    expect(s2Beats.length).toBeGreaterThan(1);
    for (const b of s2Beats) expect(b.contentStepRef).toBe("s2");
  });
});

describe("evaluatePlan（Evaluator）", () => {
  const c = goldenCases[0]!;
  const p = resolvePolicy(undefined);

  it("覆盖缺失记 DIRECTION_COVERAGE", () => {
    const full = direct({ contentModel: c.contentModel, capability: capSnapshot, frame: c.contentModel.frame });
    const partial = { ...full, scenes: full.scenes.map((s) => ({ ...s, beats: s.beats.slice(0, 2) })) };
    const diags = evaluatePlan(partial, c.contentModel, p);
    expect(diags.some((d) => d.code === "DIRECTION_COVERAGE")).toBe(true);
  });

  it("生产 diagnostics 不再包含 DIRECTION_ARC", () => {
    const plan = direct({ contentModel: c.contentModel, capability: capSnapshot, frame: c.contentModel.frame });
    expect(plan.diagnostics.some((d) => d.code === "DIRECTION_ARC")).toBe(false);
  });

  it("traceDirection 返回 Step 角色与 Scene", () => {
    const trace = traceDirection({ contentModel: c.contentModel, capability: capSnapshot, frame: c.contentModel.frame });
    expect(trace.length).toBeGreaterThan(0);
    expect(trace.every((item) => item.stepId.length > 0 && item.role.length > 0)).toBe(true);
    expect(trace.some((item) => item.sceneId !== undefined)).toBe(true);
  });

  it("contentFamily 分组只作为内部实验", () => {
    const model: ContentModel = {
      schemaVersion: "content-model/1",
      id: "cm-experiment",
      kind: "narrative",
      frame: c.contentModel.frame,
      sourceRefs: [],
      entities: [],
      claims: [],
      relations: [],
      steps: [
        { id: "s-given", kind: "given" },
        { id: "s-text", kind: "reason", description: "文字解释" },
        { id: "s-formula", kind: "reason", description: "公式解释", formula: "x = 1" },
        { id: "s-conclusion", kind: "conclusion", description: "结论" },
      ],
      material: [{ id: "m1", kind: "stem", text: "原题" }],
      sections: [],
      assumptions: [],
      uncertainties: [],
    };
    const base = direct({ contentModel: model, capability: capSnapshot, frame: model.frame });
    const experimental = planDirected(
      { contentModel: model, capability: capSnapshot, frame: model.frame },
      { sceneGrouping: "contentFamily" }
    ).plan;
    expect(base.scenes.length).toBe(1);
    expect(experimental.scenes.length).toBeGreaterThan(base.scenes.length);
  });


});

describe("旁白措辞由导演组织（content-model 只给事实）", () => {
  it("评判步骤按有无对象组织措辞", () => {
    expect(narrationOf({ id: "s", verdict: "correct", subject: "B", description: "再审应另行组成合议庭" })).toBe("B 正确：再审应另行组成合议庭");
    expect(narrationOf({ id: "s", verdict: "key", description: "已经生效" })).toBe("关键条件：已经生效");
  });

  it("结论步骤：答案带标点时不重复加", () => {
    expect(narrationOf({ id: "s", kind: "conclusion", subject: "B", description: "再审应另行组成合议庭" })).toBe("答案：B。再审应另行组成合议庭");
    expect(narrationOf({ id: "s", kind: "conclusion", subject: "选 B。" })).toBe("答案：选 B。");
  });

  it("无讨论对象时原样用 description", () => {
    expect(narrationOf({ id: "s", title: "移项", description: "两边同时减 3" })).toBe("两边同时减 3");
    expect(narrationOf({ id: "s", kind: "conclusion", description: "瑞利散射使天空呈蓝色" })).toBe("瑞利散射使天空呈蓝色");
  });

  it("求解器标题优先，其余按 kind 措辞", () => {
    expect(headingOf({ id: "s", kind: "derivation", title: "移项" }, 0)).toBe("移项");
    expect(headingOf({ id: "s", kind: "assessment", verdict: "incorrect", subject: "A" }, 0)).toBe("选项 A");
    expect(headingOf({ id: "s", kind: "assessment", verdict: "key" }, 0)).toBe("关键条件");
    expect(headingOf({ id: "s", kind: "reason" }, 2)).toBe("分析 2");
    expect(headingOf({ id: "s", kind: "conclusion", subject: "B" }, 0)).toBe("结论");
    expect(headingOf({ id: "s", kind: "knowledge" }, 0)).toBe("知识关系");
    expect(headingOf({ id: "s" }, 0)).toBeUndefined();
  });

  it("措辞表按讲解语言的主语言选取；暂无的语言回退中文", () => {
    expect(messagesFor("zh-CN").conclusionHeading).toBe("结论");
    expect(messagesFor("en").conclusionHeading).toBe("结论");
  });
});

describe("标注意图（只给含义，不给画法）", () => {
  const base = goldenCases[0]!.contentModel;
  const model: ContentModel = {
    ...base,
    material: [{ id: "opt-A", kind: "option", label: "A", text: "可由院长决定启动再审" }],
    steps: [
      { id: "s-a", title: "选项 A", verdict: "incorrect", subject: "A", description: "应提交审判委员会，不能由院长决定，还要讨论", refs: [{ spanId: "opt-A", start: 2, end: 4, exact: true }] },
      { id: "s-x", title: "旁证", verdict: "key", description: "理由", refs: [{ spanId: "not-in-material", start: 0, end: 1, exact: true }] },
      { id: "s-c", title: "结论", kind: "conclusion", subject: "B", description: "理由" },
    ],
  };

  it("只标在材料里有结论性质的锚点", () => {
    expect(annotationsOf(model.steps![0]!, model)).toEqual([{ anchor: { spanId: "opt-A", start: 2, end: 4, exact: true }, meaning: "error" }]);
    expect(annotationsOf(model.steps![1]!, model)).toEqual([]);
    expect(annotationsOf(model.steps![2]!, model)).toEqual([]);
  });

  it("标注只放在第一个 beat", () => {
    const policy: DirectionPolicy = { id: "p", version: "1", beatSplitRules: [{ match: "院长", mode: "clauses" }] };
    const plan = direct({ contentModel: model, capability: capSnapshot, frame: model.frame, policy });
    const beats = plan.scenes.flatMap((scene) => scene.beats).filter((beat) => beat.contentStepRef === "s-a");
    expect(beats.length).toBeGreaterThan(1);
    expect(beats[0]!.visual.annotations).toHaveLength(1);
    expect(beats.slice(1).every((beat) => beat.visual.annotations === undefined)).toBe(true);
    // 画面主体按步骤给：拆出的每个 beat 都以讲解材料为主体。
    expect(beats.every((beat) => beat.visual.focus === "material")).toBe(true);
  });

  it("只有结论步骤标 salience=key", () => {
    const beats = direct({ contentModel: model, capability: capSnapshot, frame: model.frame }).scenes.flatMap((s) => s.beats);
    expect(beats.map((b) => [b.contentStepRef, b.visual.salience])).toEqual([
      ["s-a", undefined],
      ["s-x", undefined],
      ["s-c", "key"],
    ]);
  });

  it("材料有标注 → material", () => {
    const withReason: ContentModel = { ...model, steps: [...model.steps!, { id: "s-r", kind: "reason", description: "推理" }] };
    const beats = direct({ contentModel: withReason, capability: capSnapshot, frame: model.frame }).scenes.flatMap((s) => s.beats);
    expect(beats.map((b) => [b.contentStepRef, b.visual.focus])).toEqual([
      ["s-a", "material"],
      ["s-x", undefined],
      ["s-c", undefined],
      ["s-r", undefined],
    ]);
  });
});

describe("复盘：结论步骤圈出答案、回顾与结论相关的标注", () => {
  const base = goldenCases[0]!.contentModel;
  const anchor = (spanId: string, start: number, end: number) => ({ spanId, start, end, exact: true });
  const model: ContentModel = {
    ...base,
    material: [
      { id: "stem", kind: "stem", text: "受上诉不加刑原则的限制" },
      { id: "opt-A", kind: "option", label: "A", text: "可由院长决定" },
      { id: "opt-B", kind: "option", label: "B", text: "应另行组成合议庭" },
    ],
    steps: [
      { id: "s-key", title: "关键条件", verdict: "key", description: "理由", refs: [anchor("stem", 1, 6)] },
      { id: "s-a", title: "选项 A", verdict: "incorrect", subject: "A", description: "理由", refs: [anchor("opt-A", 0, 4)] },
      { id: "s-b", title: "选项 B", verdict: "correct", subject: "B", description: "理由", refs: [anchor("opt-B", 1, 5)] },
      { id: "s-c", title: "结论", kind: "conclusion", subject: "B", description: "理由" },
    ],
  };

  it("正确选项整块标 answer", () => {
    expect(answerAnnotationsOf(model.steps![3]!, model)).toEqual([{ anchor: anchor("opt-B", 0, 8), meaning: "answer" }]);
    expect(answerAnnotationsOf(model.steps![2]!, model)).toEqual([]);
  });

  it("结论 beat 只回顾正确 / 关键条件", () => {
    const beats = direct({ contentModel: model, capability: capSnapshot, frame: model.frame }).scenes.flatMap((scene) => scene.beats);
    const conclusion = beats.find((beat) => beat.contentStepRef === "s-c")!;
    expect(conclusion.visual.annotations).toEqual([{ anchor: anchor("opt-B", 0, 8), meaning: "answer" }]);
    expect(conclusion.visual.revisit).toEqual([anchor("stem", 1, 6), anchor("opt-B", 1, 5)]);
    expect(beats.filter((beat) => beat !== conclusion).every((beat) => beat.visual.revisit === undefined)).toBe(true);
  });

  it("没有讲解材料（如推导题）：结论不带答案标注与回顾", () => {
    const plain: ContentModel = { ...model, material: undefined, steps: model.steps!.map(({ refs: _refs, ...step }) => step) };
    const conclusion = direct({ contentModel: plain, capability: capSnapshot, frame: plain.frame }).scenes[0]!.beats.at(-1)!;
    expect(conclusion.visual.annotations).toBeUndefined();
    expect(conclusion.visual.revisit).toBeUndefined();
  });
});

describe("参考内容（知识点）：讲完收起、可点开回看", () => {
  const base = goldenCases[0]!.contentModel;
  const model: ContentModel = {
    ...base,
    entities: [
      { id: "c1", kind: "concept", label: "甲" },
      { id: "c2", kind: "concept", label: "乙" },
    ],
    relations: [{ id: "r1", kind: "causes", fromRef: "c1", toRef: "c2" }],
    // content-model 只给事实：知识点步骤只带关系引用；放在最后也会被策略提到最前。
    steps: [
      { id: "s-2", kind: "reason", description: "理由" },
      { id: "step-relations", kind: "knowledge", relationRefs: ["r1"] },
    ],
  };
  const policy: DirectionPolicy = { id: "p", version: "1", introduceKnowledge: true };

  it("知识点步骤放最前", () => {
    const beats = direct({ contentModel: model, capability: capSnapshot, frame: model.frame, policy }).scenes.flatMap((s) => s.beats);
    expect(beats.map((b) => [b.contentStepRef, b.heading, b.narration.text])).toEqual([
      ["step-relations", "知识关系", "本题涉及的概念：甲、乙。"],
      ["s-2", "分析 1", "理由"],
    ]);
  });

  it("概念逐条讲，知识点单独一幕", () => {
    const withDefs: ContentModel = {
      ...model,
      entities: [
        { id: "c1", kind: "concept", label: "甲", description: "甲的定义" },
        { id: "c2", kind: "concept", label: "乙" },
      ],
    };
    const plan = direct({ contentModel: withDefs, capability: capSnapshot, frame: withDefs.frame, policy });
    expect(plan.scenes.map((s) => s.beats.map((b) => b.contentStepRef))).toEqual([["step-relations", "step-relations"], ["s-2"]]);
    expect(plan.scenes[0]!.beats.map((b) => [b.narration.text, b.visual.emphasisRefs, b.visual.reference])).toEqual([
      ["本题涉及的概念：甲、乙。", [], true],
      ["甲：甲的定义。", ["c1"], true],
    ]);
  });

  it("知识点只细讲前 N 个概念", () => {
    const limited: DirectionPolicy = { ...policy, limits: { maxKnowledgeConcepts: 1 } };
    const many: ContentModel = {
      ...model,
      entities: ["甲", "乙", "丙", "丁", "戊"].map((label, i) => ({ id: `c${i}`, kind: "concept" as const, label, description: `${label}的定义` })),
      relations: [0, 1, 2, 3].map((i) => ({ id: `r${i}`, kind: "causes" as const, fromRef: `c${i}`, toRef: `c${i + 1}` })),
      steps: [{ id: "step-relations", kind: "knowledge", relationRefs: ["r0", "r1", "r2", "r3"] }],
    };
    const plan = direct({ contentModel: many, capability: capSnapshot, frame: many.frame, policy: limited });
    expect(plan.scenes[0]!.beats.map((b) => b.narration.text)).toEqual(["本题涉及的概念：甲 等。", "甲：甲的定义。"]);
  });

  it("策略未声明：不讲知识点步骤，也不算覆盖缺失", () => {
    const plan = direct({ contentModel: model, capability: capSnapshot, frame: model.frame });
    expect(plan.scenes.flatMap((s) => s.beats).map((b) => b.contentStepRef)).toEqual(["s-2"]);
    expect(plan.diagnostics.some((d) => d.code === "DIRECTION_COVERAGE")).toBe(false);
  });

  it("知识点步骤带 reference 与回看交互", () => {
    const plan = direct({ contentModel: model, capability: capSnapshot, frame: model.frame, policy });
    const [knowledge, other] = plan.scenes.flatMap((scene) => scene.beats);
    expect(knowledge!.visual.reference).toBe(true);
    expect(knowledge!.interactionIntents.find((i) => i.purpose === "reveal")).toMatchObject({
      learnerAction: "tap",
      targetRefs: ["step-relations"],
      requiredCapabilities: ["interaction.reveal"],
    });
    expect(other!.visual.reference).toBeUndefined();
    expect(other!.interactionIntents.some((i) => i.purpose === "reveal")).toBe(false);
  });
});

describe("全课词表（lexicon）", () => {
  const c = goldenCases[0]!;
  const withRelations = (relations: ContentModel["relations"]): ContentModel => ({ ...c.contentModel, relations });

  it("只放本课出现过、两端都在、且措辞表有词的关系类型", () => {
    const model = withRelations([
      { id: "r1", kind: "causes", fromRef: "a", toRef: "b" },
      { id: "r2", kind: "other", fromRef: "b", toRef: "c" },
      { id: "r3", kind: "contains", fromRef: "a" },
    ]);
    const plan = direct({ contentModel: model, capability: capSnapshot, frame: model.frame });
    expect(plan.lexicon).toEqual({ relationKinds: { causes: messagesFor("zh").relationKinds.causes } });
  });

  it("没有可写词的关系时不给词表", () => {
    const model = withRelations([{ id: "r1", kind: "other", fromRef: "a", toRef: "b" }]);
    expect(direct({ contentModel: model, capability: capSnapshot, frame: model.frame }).lexicon).toBeUndefined();
  });
});

describe("故意不讲的步骤（omittedSteps）", () => {
  it("不介绍知识点时记入 omittedSteps", () => {
    const c = goldenCases[0]!;
    const model: ContentModel = { ...c.contentModel, steps: [...(c.contentModel.steps ?? []), { id: "step-k", kind: "knowledge", relationRefs: [] }] };
    const off = direct({ contentModel: model, capability: capSnapshot, frame: model.frame, policy: { introduceKnowledge: false } as DirectionPolicy });
    expect(off.omittedSteps).toEqual([{ stepRef: "step-k", reason: "policy.introduceKnowledge" }]);
    const on = direct({ contentModel: model, capability: capSnapshot, frame: model.frame, policy: { introduceKnowledge: true } as DirectionPolicy });
    expect(on.omittedSteps).toBeUndefined();
  });
});

describe("未核实主张的措辞", () => {
  const base = goldenCases[0]!.contentModel;
  const model: ContentModel = {
    ...base,
    claims: [{ id: "c1", verification: "unverified" }],
    steps: [{ id: "s1", kind: "reason", description: "天空是蓝色的", claimRefs: ["c1"] }],
  };

  it("开启策略时加一般认为", () => {
    const plan = direct({ contentModel: model, capability: capSnapshot, frame: model.frame, policy: { hedgeUnverified: true } as DirectionPolicy });
    expect(plan.scenes.flatMap((scene) => scene.beats).map((beat) => beat.narration.text)).toEqual(["一般认为，天空是蓝色的"]);
  });

  it("关闭策略时保持原文", () => {
    const plan = direct({ contentModel: model, capability: capSnapshot, frame: model.frame });
    expect(plan.scenes.flatMap((scene) => scene.beats).map((beat) => beat.narration.text)).toEqual(["天空是蓝色的"]);
  });
});
