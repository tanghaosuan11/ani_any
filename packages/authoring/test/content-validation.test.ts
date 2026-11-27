import { describe, expect, it } from "vitest";
import type { ContentModel, KnowledgePack } from "@aniany/contracts";
import {
  contentPathOf,
  contentStats,
  measureClaimChainCoverage,
  measureMustExplainCoverage,
  validateContent,
  validateContentReferences,
  validateExplanationSupport,
} from "../src/content-validation";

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
    entities: [{ id: "e1" }, { id: "e2" }],
    claims: [{ id: "c1" }, { id: "c2" }],
    relations: [{ id: "r1", kind: "causes", fromRef: "e1", toRef: "e2" }],
    steps: [
      { id: "step-reason-1", kind: "reason", description: "解释一", claimRefs: ["c1"] },
      { id: "step-reason-2", kind: "reason", description: "解释二", claimRefs: ["c2"] },
      { id: "step-conclusion", kind: "conclusion" },
    ],
    sections: [],
    assumptions: [],
    uncertainties: [],
    ...patch,
  };
}

function knowledge(patch: Partial<KnowledgePack> = {}): KnowledgePack {
  return {
    id: "kp",
    concepts: [{ id: "e1", term: "概念一" }, { id: "e2", term: "概念二" }],
    claims: [
      { id: "c1", text: "主张一", evidenceRefs: [], confidence: "high", verification: "verified", modality: "text" },
      { id: "c2", text: "主张二", evidenceRefs: [], confidence: "high", verification: "verified", modality: "text" },
    ],
    relations: [{ id: "r1", kind: "causes", fromRef: "e1", toRef: "e2" }],
    uncertainties: [],
    frame,
    conclusion: { answer: "结论", explanation: ["解释一", "解释二"], explanationClaimRefs: [["c1"], ["c2"]] },
    modelProvenance: { provider: "t", model: "t", promptVersion: "1" },
    ...patch,
  };
}

describe("内容校验", () => {
  it("按路径统计覆盖率", () => {
    const stats = contentStats(model());
    expect(stats.path).toBe("narrative");
    expect(stats.stepClaimCoverage).toBeCloseTo(2 / 3);
    expect(stats.claimRefCoverage).toBe(1);
    expect(stats.relationCoverage).toBe(0);
    expect(contentPathOf(model({ domainPayload: { packId: "p", packVersion: "1", payload: null } }))).toBe("solver");
  });

  it("未知 claim/relation/section 报 error/warning", () => {
    const diagnostics = validateContentReferences(
      model({
        steps: [
          { id: "s", kind: "reason", claimRefs: ["missing"], relationRefs: ["missing"], section: "missing" },
        ],
      })
    );
    expect(diagnostics.map((item) => item.code)).toEqual(
      expect.arrayContaining(["CONTENT_UNKNOWN_CLAIM_REF", "CONTENT_UNKNOWN_RELATION_REF", "CONTENT_UNKNOWN_SECTION_REF"])
    );
    expect(diagnostics.find((item) => item.code === "CONTENT_UNKNOWN_CLAIM_REF")?.severity).toBe("error");
  });

  it("解释引用未投影到 Step 报警", () => {
    const diagnostics = validateExplanationSupport(knowledge(), model({ steps: [{ id: "step-reason-1", kind: "reason", claimRefs: [] }] }));
    expect(diagnostics.some((item) => item.code === "EXPLANATION_REF_NOT_PROJECTED")).toBe(true);
  });

  it("解释条数与引用长度不一致报警", () => {
    const diagnostics = validateExplanationSupport(
      knowledge({ conclusion: { answer: "结论", explanation: ["一", "二"], explanationClaimRefs: [["c1"]] } }),
      model()
    );
    expect(diagnostics.some((item) => item.code === "EXPLANATION_REFS_LENGTH_MISMATCH")).toBe(true);
  });

  it("must-explain 区分覆盖与缺失", () => {
    expect(measureMustExplainCoverage(model(), ["c1", "missing"])).toEqual({ covered: ["c1"], missing: ["missing"] });
  });

  it("显式 Claim 关系才计入链", () => {
    const chain = measureClaimChainCoverage(
      knowledge({ relations: [{ id: "rc", kind: "causes", fromRef: "c1", toRef: "c2" }] }),
      model(),
      ["c1", "c2"]
    );
    expect(chain).toMatchObject({ chains: 1, unknown: [], missing: [] });
  });

  it("Concept 关系不伪装成 Claim 链", () => {
    const chain = measureClaimChainCoverage(knowledge(), model(), ["c1", "c2"]);
    expect(chain).toMatchObject({ chains: 0, unknown: ["c1", "c2"] });
  });

  it("聚合审计返回统计、覆盖与诊断", () => {
    const audit = validateContent(knowledge(), model(), ["c1"]);
    expect(audit.stats.claims).toBe(2);
    expect(audit.mustExplain.covered).toEqual(["c1"]);
    expect(audit.diagnostics).toEqual([]);
  });
});
