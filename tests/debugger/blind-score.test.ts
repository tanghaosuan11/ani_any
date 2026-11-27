import { describe, expect, it } from "vitest";
import { buildBlindScorePrompt, deBlindScores, type PairScore } from "../../scripts/lib/blind-score";

const score = (value: number): PairScore => ({
  x: { coverage: value, evidence: value, chain: value, length: value, clarity: value, overall: value },
  y: { coverage: 0, evidence: 0, chain: 0, length: 0, clarity: 0, overall: 0 },
  winner: "x",
});

describe("LLM 盲评预读", () => {
  it("prompt 同时包含 X/Y 与维度", () => {
    const prompt = buildBlindScorePrompt({ question: "题", x: ["方案一"], y: ["方案二"] });
    expect(prompt.system).toContain("coverage");
    expect(prompt.user).toContain("方案一");
    expect(prompt.user).toContain("方案二");
  });

  it("X/Y 映射回 A0/A1", () => {
    const summary = deBlindScores([{ pair: { runId: "r", question: "题", x: "a1", y: "a0" }, score: score(2) }]);
    expect(summary.wins.a1).toBe(1);
    expect(summary.delta.overall).toBe(2);
  });
});
