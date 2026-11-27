import { describe, expect, it } from "vitest";
import type { KnowledgePack, SourceBundle } from "@aniany/contracts";
import { defineContentModelStage, resolveSceneLayout } from "@aniany/authoring";
import { algebraDomainPack } from "@aniany/domains";

function source(question: string): SourceBundle {
  return { id: "src", request: { question, language: "zh" }, assets: [], readings: [], diagnostics: [] };
}

function knowledge(contentKind: "procedural" | "computed"): KnowledgePack {
  return {
    id: "kp",
    concepts: [],
    claims: [
      {
        id: "k1",
        text: "2x + 3 = 7",
        evidenceRefs: [],
        confidence: "high",
        verification: "unverified",
        modality: "text",
      },
    ],
    relations: [],
    uncertainties: [],
    frame: {
      intent: "explain",
      contentKind,
      audience: { language: "zh" },
      depth: "brief",
      requiredCapabilities: ["visual.text"],
    },
    modelProvenance: { provider: "test", model: "test", promptVersion: "1" },
  };
}

describe("content-model：有求解器时不被 LLM contentKind 误判挡住", () => {
  it("方程题仍走 algebra 求解器", async () => {
    const stage = defineContentModelStage({ solvers: [algebraDomainPack] });
    const out = await stage.execute(undefined as never, {
      knowledge: knowledge("procedural"),
      source: source("解方程 2x + 3 = 7"),
    });
    expect(out.status).toBe("succeeded");
    if (out.status !== "succeeded") return;
    expect(out.output.kind).toBe("computed");
    expect(out.output.frame.contentKind).toBe("computed");
    expect(out.output.steps?.map((s) => s.formula)).toEqual(["2x + 3 = 7", "2x = 7 - 3", "2x = 4", "x = 2"]);
    expect(out.output.answer?.answer).toBe("x = 2");
    expect(out.output.domainPayload?.packId).toBe("algebra");
  });

  it("求解器按顺序尝试，记下实际用的", async () => {
    const never = { ...algebraDomainPack, id: "never", semantic: { id: "never", version: "1", solve: () => ({ payload: null, steps: [] }) } };
    const stage = defineContentModelStage({ solvers: [never, algebraDomainPack] });
    const out = await stage.execute(undefined as never, { knowledge: knowledge("procedural"), source: source("解方程 2x + 3 = 7") });
    if (out.status !== "succeeded") throw new Error("应成功");
    expect(out.output.domainPayload?.packId).toBe("algebra");
    expect(out.output.steps?.at(-1)?.formula).toBe("x = 2");
  });

  it("无求解器时给出分析与结论步骤", async () => {
    const stage = defineContentModelStage({ solvers: [algebraDomainPack] });
    const k = knowledge("procedural");
    k.conclusion = { answer: "D", explanation: ["不起诉决定不会因自诉自动撤销。", "最高检可撤销确有错误的不起诉决定。"] };
    const out = await stage.execute(undefined as never, { knowledge: k, source: source("法律选择题") });
    expect(out.status).toBe("succeeded");
    if (out.status !== "succeeded") return;
    expect(out.output.steps?.map((s) => s.kind)).toEqual(["reason", "reason", "conclusion"]);
    expect(out.output.steps?.at(-1)?.description).toBe("D");
    expect(out.output.answer?.answer).toBe("D");
  });

  it("没有推导事实时把误标的 computed 降为 narrative", async () => {
    const stage = defineContentModelStage();
    const k = knowledge("computed");
    k.conclusion = { answer: "撤销权因期间届满、放弃或最长期间届满而消灭。", explanation: ["撤销权受除斥期间限制。", "知道撤销事由后明确放弃的，撤销权消灭。"] };
    const out = await stage.execute(undefined as never, { knowledge: k, source: source("合同撤销权在什么情况下消灭？") });
    if (out.status !== "succeeded") throw new Error("应成功");
    expect(out.output.kind).toBe("narrative");
    expect(out.output.frame.contentKind).toBe("narrative");
    expect(out.output.steps?.some((step) => step.formula)).toBe(false);
    expect(out.output.steps?.map((step) => step.kind)).toEqual(["reason", "reason", "conclusion"]);
  });

  it("按公式类型选版式", () => {
    const policy = algebraDomainPack.composition.layout!;
    const base = { id: "scene-1", role: "develop" as const };
    const noFormula = {
      ...base,
      beats: [{ id: "b1", contentStepRef: "s1", semanticRefs: [], visual: { requiredCapabilities: [], preferredCapabilities: [], emphasisRefs: [] }, narration: { text: "理由", sentences: ["理由"], claimRefs: [], semanticRefs: [] }, interactionIntents: [] }],
    };
    const withFormula = {
      ...base,
      beats: [{ ...noFormula.beats[0]!, formula: "x = 2" }],
    };
    const content = { kind: "procedural", frame: { intent: "explain" } } as never;
    expect(resolveSceneLayout(noFormula as never, content, policy).template).toBe("flow");
    expect(resolveSceneLayout(withFormula as never, content, policy).template).toBe("lecture");
    const computed = { kind: "computed", frame: { intent: "solve" } } as never;
    expect(resolveSceneLayout(withFormula as never, computed, policy).template).toBe("derivation");
  });

  it("无解时保持 contentKind", async () => {
    const stage = defineContentModelStage({ solvers: [algebraDomainPack] });
    const out = await stage.execute(undefined as never, {
      knowledge: knowledge("procedural"),
      source: source("什么是光合作用"),
    });
    expect(out.status).toBe("succeeded");
    if (out.status !== "succeeded") return;
    expect(out.output.kind).toBe("procedural");
    expect(out.output.steps?.map((s) => s.formula)).toEqual([undefined]);
    expect(out.output.answer).toBeUndefined();
  });

  it("求解器方程课不画坐标事实", async () => {
    const stage = defineContentModelStage({ solvers: [algebraDomainPack] });
    const out = await stage.execute(undefined as never, {
      knowledge: {
        ...knowledge("procedural"),
        plots: [{ kind: "numberline", label: "x = 2", points: [{ value: 2 }] }],
      },
      source: source("解方程 2x + 3 = 7"),
    });
    expect(out.status).toBe("succeeded");
    if (out.status !== "succeeded") return;
    expect(out.output.answer?.answer).toBe("x = 2");
    expect(out.output.plots).toBeUndefined();
  });
});
