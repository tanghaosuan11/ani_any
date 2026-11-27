import { describe, expect, it } from "vitest";
import type { ContentModel, KnowledgePack } from "@aniany/contracts";
import {
  applyExplanationUnits,
  buildExplanationUnitsPrompt,
  ExplanationUnitsFileSchema,
  explanationUnitsPromptInput,
  explanationUnitsPromptVersion,
  stepsFromExplanationUnits,
  validateExplanationUnits,
  type ExplanationUnit,
} from "../src/explanation-units";

const frame: ContentModel["frame"] = {
  intent: "explain",
  contentKind: "narrative",
  audience: { language: "zh" },
  depth: "standard",
  requiredCapabilities: [],
};

function model(patch: Partial<ContentModel> = {}): ContentModel {
  return {
    schemaVersion: "content-model/1",
    id: "cm",
    kind: "narrative",
    frame,
    sourceRefs: [],
    entities: [],
    claims: [{ id: "c1" }, { id: "c2" }],
    relations: [{ id: "r1", kind: "causes", fromRef: "e1", toRef: "e2" }],
    steps: [
      { id: "step-given", kind: "given" },
      { id: "step-reason-1", kind: "reason", description: "旧解释", claimRefs: ["c1"] },
      { id: "step-conclusion", kind: "conclusion", description: "结论" },
    ],
    sections: [],
    assumptions: [],
    uncertainties: [],
    ...patch,
  };
}

function knowledge(): KnowledgePack {
  return {
    id: "kp",
    concepts: [{ id: "e1", term: "一" }, { id: "e2", term: "二" }],
    claims: [
      { id: "c1", text: "主张一", evidenceRefs: [], confidence: "high", verification: "verified", modality: "text" },
      { id: "c2", text: "主张二", evidenceRefs: [], confidence: "high", verification: "verified", modality: "text" },
    ],
    relations: [{ id: "r1", kind: "causes", fromRef: "e1", toRef: "e2" }],
    uncertainties: [],
    frame,
    conclusion: { answer: "结论", explanation: ["旧解释"] },
    modelProvenance: { provider: "t", model: "t", promptVersion: "1" },
  };
}

const units: ExplanationUnit[] = [
  { id: "u1", text: "新解释一", claimRefs: ["c1"], relationRefs: ["r1"], role: "mechanism" },
  { id: "u2", text: "新解释二", claimRefs: ["c2"], role: "example" },
];

describe("explanationUnits 实验 sidecar", () => {
  it("投影成现有 reason Step", () => {
    const steps = stepsFromExplanationUnits(units);
    expect(steps.map((step) => step.id)).toEqual(["step-reason-1", "step-reason-2"]);
    expect(steps[0]?.claimRefs).toEqual(["c1"]);
    expect(steps[0]?.relationRefs).toEqual(["r1"]);
    expect(steps.every((step) => step.kind === "reason")).toBe(true);
  });

  it("替换 reason Step 且保留 given/conclusion", () => {
    const result = applyExplanationUnits(model(), units, knowledge());
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.model.steps?.map((step) => step.id)).toEqual([
      "step-given",
      "step-reason-1",
      "step-reason-2",
      "step-conclusion",
    ]);
    expect(result.model.steps?.[1]?.description).toBe("新解释一");
  });

  it("投影复用原 reason Step 的 id", () => {
    const base = model({
      steps: [
        { id: "step-given", kind: "given" },
        { id: "step-cl1", kind: "reason", claimRefs: ["c1"] },
        { id: "step-cl2", kind: "reason", claimRefs: ["c2"] },
        { id: "step-conclusion", kind: "conclusion" },
      ],
    });
    const result = applyExplanationUnits(base, units, knowledge());
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.projection.reused).toEqual(["step-cl1", "step-cl2"]);
  });

  it("未覆盖的 reason Step 记入 dropped", () => {
    const base = model({
      steps: [
        { id: "step-cl1", kind: "reason", claimRefs: ["c1"] },
        { id: "step-cl2", kind: "reason", claimRefs: ["c2"] },
      ],
    });
    const result = applyExplanationUnits(base, [units[0]!], knowledge());
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.projection.dropped).toEqual(["step-cl2"]);
  });

  it("超出原数量的单元新建 step-reason id", () => {
    const result = applyExplanationUnits(model(), units, knowledge());
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.projection.created).toEqual(["step-reason-2"]);
  });

  it("未知 Claim/Relation 拒绝投影", () => {
    const bad: ExplanationUnit[] = [{ id: "u", text: "坏", claimRefs: ["missing"], relationRefs: ["missing"] }];
    expect(validateExplanationUnits(bad, knowledge())).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ code: "UNIT_UNKNOWN_CLAIM", severity: "error" }),
        expect.objectContaining({ code: "UNIT_UNKNOWN_RELATION", severity: "error" }),
      ])
    );
    expect(applyExplanationUnits(model(), bad, knowledge()).ok).toBe(false);
  });

  it("solver 路径拒绝投影", () => {
    const solver = model({ domainPayload: { packId: "p", packVersion: "1", payload: null } });
    const result = applyExplanationUnits(solver, units, knowledge());
    expect(result.ok).toBe(false);
    expect(result.diagnostics.some((item) => item.code === "UNIT_PATH_UNSUPPORTED")).toBe(true);
  });

  it("sidecar 文件 schema 可解析", () => {
    expect(ExplanationUnitsFileSchema.parse({ schemaVersion: "explanation-units/1", units })).toMatchObject({ units });
  });

  it("长度预算切换到 a1/2", () => {
    const input = explanationUnitsPromptInput("为什么", knowledge());
    expect(explanationUnitsPromptVersion({ maxTotalChars: 300 })).toBe("a1/2");
    expect(buildExplanationUnitsPrompt(input, { maxTotalChars: 300 }).system).toContain("300");
  });

  it("严格底稿切换到 a1/4", () => {
    const input = explanationUnitsPromptInput("为什么", knowledge());
    expect(explanationUnitsPromptVersion({ strictDraft: true })).toBe("a1/4");
    expect(buildExplanationUnitsPrompt(input, { strictDraft: true }).system).toContain("底稿");
  });

  it("A1 prompt 只引用给定 id", () => {
    const prompt = buildExplanationUnitsPrompt(explanationUnitsPromptInput("为什么", knowledge()));
    expect(prompt.user).toContain("c1");
    expect(prompt.user).toContain("r1");
    expect(prompt.user).toContain("旧解释");
    expect(prompt.system).toContain("explanation-units/1");
    expect(prompt.system).toContain("不写画法");
  });
});
