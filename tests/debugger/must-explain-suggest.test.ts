import { describe, expect, it } from "vitest";
import type { KnowledgePack } from "@aniany/contracts";
import {
  buildMustExplainPrompt,
  mustExplainPromptInput,
  validateSuggestion,
} from "../../scripts/lib/must-explain-suggest";

function knowledge(): KnowledgePack {
  return {
    id: "kp",
    concepts: [],
    claims: [
      { id: "c1", text: "原因", evidenceRefs: [], confidence: "high", verification: "verified", modality: "text" },
      { id: "c2", text: "结论", evidenceRefs: [], confidence: "high", verification: "verified", modality: "text" },
    ],
    relations: [{ id: "r1", kind: "causes", fromRef: "e1", toRef: "e2" }],
    uncertainties: [],
    frame: { intent: "explain", contentKind: "narrative", audience: { language: "zh" }, depth: "standard", requiredCapabilities: [] },
    conclusion: { answer: "答" },
    modelProvenance: { provider: "t", model: "t", promptVersion: "1" },
  };
}

describe("must-explain LLM 建议", () => {
  it("prompt 不看生成步骤", () => {
    const prompt = buildMustExplainPrompt(mustExplainPromptInput("为什么", knowledge()));
    expect(prompt.system).toContain("不要看");
    expect(prompt.user).toContain("c1");
    expect(prompt.user).toContain("r1");
  });

  it("未知 claim 被丢弃", () => {
    const checked = validateSuggestion({ claimIds: ["c1", "c9", "c1"] }, new Set(["c1", "c2"]));
    expect(checked.claimIds).toEqual(["c1"]);
    expect(checked.dropped).toEqual(["c9"]);
  });
});
