import type { Schema } from "@aniany/contracts";
import type { BlindReviewPair } from "./blind-review";

/** LLM 盲评预读：只做信号，不替代 2 人人工盲评。 */

export const SCORE_DIMENSIONS = ["coverage", "evidence", "chain", "length", "clarity", "overall"] as const;
export type ScoreDimension = (typeof SCORE_DIMENSIONS)[number];
export type ScoreSheet = Record<ScoreDimension, number>;
export interface PairScore {
  x: ScoreSheet;
  y: ScoreSheet;
  winner: "x" | "y" | "tie";
  notes?: string;
}

export const BLIND_SCORE_PROMPT_VERSION = "blind-score/1";

export const PairScoreSchema: Schema<PairScore> = {
  parse(input: unknown): PairScore {
    const value = input as { x?: unknown; y?: unknown; winner?: unknown; notes?: unknown };
    const sheet = (raw: unknown): ScoreSheet => {
      const record = raw as Record<string, unknown>;
      const out = {} as ScoreSheet;
      for (const dimension of SCORE_DIMENSIONS) {
        const score = Number(record?.[dimension]);
        if (!Number.isFinite(score) || score < 0 || score > 2) throw new Error(`分数无效：${dimension}`);
        out[dimension] = score;
      }
      return out;
    };
    if (value.winner !== "x" && value.winner !== "y" && value.winner !== "tie") throw new Error("winner 必须是 x/y/tie");
    return {
      x: sheet(value.x),
      y: sheet(value.y),
      winner: value.winner,
      ...(typeof value.notes === "string" ? { notes: value.notes } : {}),
    };
  },
};

export function buildBlindScorePrompt(input: {
  question: string;
  x: readonly string[];
  y: readonly string[];
}): { system: string; user: string } {
  const system = [
    "你是教学讲解评审。只比较方案 X 与方案 Y，不知道它们来自哪个版本。",
    "维度（0–2）：coverage=是否覆盖回答所必需的主张；evidence=依据是否准确、可追溯；",
    "chain=解释是否连续、有因果/推理链；length=长度与节奏是否合适；clarity=教学清晰度；overall=总体。",
    "不要因为更长就给高分；不要补充方案里没有的事实。",
    "只输出 JSON：{\"x\":{\"coverage\":0,\"evidence\":0,\"chain\":0,\"length\":0,\"clarity\":0,\"overall\":0},",
    "\"y\":{...},\"winner\":\"x|y|tie\",\"notes\":\"一句话\"}。",
  ].join("\n");
  return {
    system,
    user: JSON.stringify({
      question: input.question,
      x: input.x.map((text, index) => `${index + 1}. ${text}`),
      y: input.y.map((text, index) => `${index + 1}. ${text}`),
    }),
  };
}

export interface BlindScoreSummary {
  pairs: number;
  wins: { a0: number; a1: number; tie: number };
  average: { a0: ScoreSheet; a1: ScoreSheet };
  delta: ScoreSheet;
}

export function deBlindScores(
  scored: ReadonlyArray<{ pair: Omit<BlindReviewPair, "file">; score: PairScore }>
): BlindScoreSummary {
  const empty = (): ScoreSheet => ({ coverage: 0, evidence: 0, chain: 0, length: 0, clarity: 0, overall: 0 });
  const totals = { a0: empty(), a1: empty() };
  const wins = { a0: 0, a1: 0, tie: 0 };
  for (const item of scored) {
    const side = (id: "a0" | "a1") => (item.pair.x === id ? item.score.x : item.score.y);
    for (const dimension of SCORE_DIMENSIONS) {
      totals.a0[dimension] += side("a0")[dimension];
      totals.a1[dimension] += side("a1")[dimension];
    }
    if (item.score.winner === "tie") wins.tie++;
    else {
      const winner = item.score.winner === "x" ? item.pair.x : item.pair.y;
      wins[winner]++;
    }
  }
  const count = Math.max(scored.length, 1);
  const average = { a0: empty(), a1: empty() };
  const delta = empty();
  for (const dimension of SCORE_DIMENSIONS) {
    average.a0[dimension] = Math.round((totals.a0[dimension] / count) * 100) / 100;
    average.a1[dimension] = Math.round((totals.a1[dimension] / count) * 100) / 100;
    delta[dimension] = Math.round((average.a1[dimension] - average.a0[dimension]) * 100) / 100;
  }
  return { pairs: scored.length, wins, average, delta };
}
