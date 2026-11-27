import { describe, expect, it } from "vitest";
import type { CompiledArtifact, ContentModel, DirectionPlan, SceneRepresentation } from "@aniany/contracts";
import { ScriptedChatModel } from "@aniany/models";
import { InMemoryArtifactStore, InMemoryCacheStore, InMemoryRunStore, runPipeline } from "@aniany/pipeline";
import { buildWorkflow } from "../scripts/lib/profiles";
import { generalProfile } from "@aniany/domains/profiles";

const QUESTION = "小球从静止开始下落 2 秒，重力加速度取 9.8。求：下落距离；落地速度。";
/** knowledge 请求里带的原文片段中，含关键条件的那一句（由 knowledge 提示词收到后回填）。 */
const keySpan = { id: "" };

/** 按提示词分流的脚本模型：knowledge 给解答与题干关键条件，derivation 给两问推导，scenario 不出面板。 */
const model = new ScriptedChatModel("fake", (request) => {
  if (request.system?.includes("推导整理者")) {
    return {
      sections: [
        { title: "下落距离", steps: [{ latex: "s=\\frac{1}{2}gt^2", say: "从静止下落，位移与时间的平方成正比" }, { latex: "s=19.6", say: "代入时间和重力加速度得到距离" }] },
        { title: "落地速度", steps: [{ latex: "v=gt=19.6", say: "速度随时间均匀增加" }] },
      ],
    };
  }
  if (request.system?.includes("知识抽取器")) {
    const spans = (JSON.parse(request.user) as { spans: Array<{ id: string; text: string }> }).spans;
    keySpan.id = spans.find((span) => span.id !== "stem" && span.text.includes("从静止开始下落"))!.id;
    return {
      conclusion: { answer: "下落 19.6 米，速度 19.6 米每秒", explanation: ["自由落体", "匀加速"], confidence: "high" },
      concepts: [],
      claims: [],
      relations: [],
      uncertainties: [],
      frame: { intent: "solve", contentKind: "procedural", audience: { language: "zh" }, depth: "standard" },
      assessments: [{ spanId: keySpan.id, verdict: "key", quote: "从静止开始下落", reason: "初速度为零" }],
    };
  }
  return { panels: [] };
});

async function run() {
  const runtime = { store: new InMemoryArtifactStore(), runStore: new InMemoryRunStore(), cacheStore: new InMemoryCacheStore() };
  const result = await runPipeline(runtime, buildWorkflow(generalProfile, { chat: model }, { stagingMode: "legacy" }), { seed: { question: QUESTION, language: "zh" }, runId: "r1" });
  const read = async <T>(stage: string) => (await runtime.store.read(result.outputs[stage]!)).payload as T;
  return {
    content: await read<ContentModel>("content-model"),
    plan: await read<DirectionPlan>("direction"),
    repr: await read<SceneRepresentation>("composition"),
    compiled: await read<CompiledArtifact>("compile"),
  };
}

describe("解答题逐行推导端到端（derivation → content-model → direction → composition → compile）", () => {
  it("推导步骤取代逐条理由", async () => {
    const { content } = await run();
    expect(content.kind).toBe("computed");
    expect(content.sections).toEqual([{ id: "sec-1", title: "下落距离" }, { id: "sec-2", title: "落地速度" }]);
    expect(content.steps!.map((s) => [s.kind, s.section])).toEqual([
      ["given", undefined],
      ["assessment", undefined],
      ["derivation", "sec-1"],
      ["derivation", "sec-1"],
      ["derivation", "sec-2"],
      ["conclusion", undefined],
    ]);
  });

  it("按小问分幕，复盘逐问回顾", async () => {
    const { plan } = await run();
    expect(plan.scenes.map((s) => s.beats.map((b) => b.contentStepRef))).toEqual([
      ["step-given", `step-${keySpan.id}`],
      ["step-sec-1-1", "step-sec-1-2"],
      ["step-sec-2-1"],
      ["step-conclusion", "step-conclusion"],
    ]);
    // 读题：以原题为画面主体，旁白说清本题要求（不逐字念题干）。
    expect(plan.scenes[0]!.beats[0]).toMatchObject({ heading: "题目", visual: { focus: "material" }, narration: { text: "先看题目。本题要求：下落距离、落地速度。" } });
    const first = plan.scenes[1]!.beats[0]!;
    expect(first).toMatchObject({ heading: "下落距离", formula: "s=\\frac{1}{2}gt^2", narration: { text: "从静止下落，位移与时间的平方成正比" } });
    // 复盘：每问一拍，公式取该问最后一步、旁白取该问最后一句说明；画面主体是公式，不回到原题上标注。
    const recap = plan.scenes[3]!.beats;
    expect(recap.map((b) => [b.heading, b.formula, b.narration.text, b.visual.focus, b.visual.requiredCapabilities])).toEqual([
      ["结论", "s=19.6", "最后回顾各问的结论。代入时间和重力加速度得到距离", undefined, ["visual.equation.transform"]],
      ["结论", "v=gt=19.6", "速度随时间均匀增加", undefined, ["visual.equation.transform"]],
    ]);
    expect(recap.every((b) => b.visual.annotations === undefined && b.visual.revisit === undefined)).toBe(true);
  });

  it("读题用题板，小问与复盘用板书", async () => {
    const { repr, compiled } = await run();
    const scenes = repr.document.scenes;
    expect(scenes.map((s) => s.layout.template)).toEqual(["board", "derivation", "derivation", "derivation"]);
    const titles = scenes.flatMap((s) => s.nodes.filter((n) => n.layoutIntent?.region === "title").map((n) => n.props.text));
    expect(titles).toEqual(["01 · 下落距离", "02 · 落地速度", "03 · 结论"]);
    expect(compiled.ok).toBe(true);
  });

  it("题板离开后左上角出现回看入口", async () => {
    const { plan, repr, compiled } = await run();
    const ui = repr.document.ui!;
    const firstOfSection = plan.scenes[1]!.beats[0]!.id;
    expect(ui.nodes.map((n) => [n.id, n.componentType, n.beatId, n.layoutIntent?.uiSlot, n.layoutIntent?.appear])).toEqual([
      ["material-beat-step-given", "board", firstOfSection, "overlay", "on-demand"],
      ["entry-beat-step-given", "entry", firstOfSection, "top-left", undefined],
    ]);
    expect(ui.nodes[0]!.props).toMatchObject({ panel: true, blocks: [{ id: "stem", text: QUESTION }] });
    expect(ui.interactions).toEqual([{ id: "ii-beat-step-given-reveal", kind: "reveal", trigger: "entry-beat-step-given", targets: ["material-beat-step-given"] }]);

    const playable = JSON.parse(compiled.playable) as {
      timeline: Array<{ kind: string; nodeId?: string; beatId?: string; at?: number }>;
      interactions: Array<{ kind: string; payload: Record<string, unknown> }>;
    };
    const card = playable.timeline.filter((e) => e.nodeId === "ui:material-beat-step-given");
    expect(card.map((e) => [e.kind, e.at])).toEqual([["hide", 0]]);
    const entryShow = playable.timeline.find((e) => e.kind === "show" && e.nodeId === "ui:entry-beat-step-given")!;
    const sectionStart = playable.timeline.find((e) => e.kind === "narration" && e.beatId === firstOfSection)!;
    expect(entryShow.at).toBe(sectionStart.at);
    const revealTargets = playable.interactions
      .filter((item) => item.kind === "reveal")
      .map((item) => (item.payload as { targets: string[] }).targets);
    expect(revealTargets).toEqual([["ui:material-beat-step-given"]]);
  });
});
