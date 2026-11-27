/** LLM 盲评预读：不替代 2 人人工盲评，只作为 A1 Go/No-Go 的辅助信号。 */
import { writeFileSync } from "node:fs";
import { join } from "node:path";
import { runModelExtraction } from "@aniany/authoring";
import type { FrozenBaseline } from "./lib/director-baseline";
import { buildBlindReview, type BlindReviewPair } from "./lib/blind-review";
import { BLIND_SCORE_PROMPT_VERSION, buildBlindScorePrompt, deBlindScores, PairScoreSchema, type PairScore } from "./lib/blind-score";
import { readFrozenRun, readJson } from "./lib/frozen-run";
import { createRuntimeModels } from "./lib/llm";

function arg(name: string): string | undefined {
  const index = process.argv.indexOf(name);
  return index >= 0 ? process.argv[index + 1] : undefined;
}

const baseline = arg("--baseline") ?? "ai-runs/director-baseline";
const a1Dir = arg("--a1") ?? "ai-runs/a1";
const out = arg("--out") ?? "ai-runs/blind-review/llm-scores.json";
const manifest = readJson<FrozenBaseline>(join(baseline, "manifest.json"));
if (!manifest) {
  console.error(`${baseline} 缺少 manifest.json`);
  process.exit(1);
}
const models = createRuntimeModels();
console.log(`model: ${models.label}；prompt ${BLIND_SCORE_PROMPT_VERSION}`);

const scored: Array<{ pair: Omit<BlindReviewPair, "file">; score: PairScore }> = [];
const results: Array<{
  runId: string;
  question: string;
  x: "a0" | "a1";
  y: "a0" | "a1";
  score?: unknown;
  error?: string;
}> = [];
for (const frozen of manifest.runs) {
  const run = readFrozenRun(baseline, frozen.runId);
  if (!run.contentModel) continue;
  const a1Meta = readJson<{ projectable?: boolean; projected?: boolean }>(join(a1Dir, frozen.runId, "meta.json"));
  if (a1Meta?.projectable !== true && a1Meta?.projected !== true) continue;
  const units = readJson<{ units?: Array<{ text: string; claimRefs?: string[]; relationRefs?: string[] }> }>(
    join(a1Dir, frozen.runId, "units.json")
  )?.units;
  if (!units?.length) continue;
  const a0 = (run.contentModel.steps ?? [])
    .filter((step) => step.kind === "reason")
    .map((step) => `${step.description ?? ""}${step.claimRefs?.length ? ` [${step.claimRefs.join(", ")}]` : ""}`);
  const a1 = units.map((unit) => {
    const refs = [...(unit.claimRefs ?? []), ...(unit.relationRefs ?? [])];
    return `${unit.text}${refs.length > 0 ? ` [${refs.join(", ")}]` : ""}`;
  });
  if (!a0.length) continue;
  const built = buildBlindReview({
    runId: frozen.runId,
    question: run.meta?.question ?? frozen.question,
    a0,
    a1,
  });
  const prompt = buildBlindScorePrompt({
    question: built.pair.question,
    x: built.pair.x === "a0" ? a0 : a1,
    y: built.pair.y === "a0" ? a0 : a1,
  });
  const result = await runModelExtraction(models.chat, prompt.system, prompt.user, PairScoreSchema);
  if (!result.ok) {
    results.push({ ...built.pair, error: result.failure.code });
    console.log(`${frozen.runId.slice(0, 12)} | 失败 ${result.failure.code}`);
    continue;
  }
  scored.push({ pair: built.pair, score: result.output });
  results.push({ ...built.pair, score: result.output });
  console.log(`${frozen.runId.slice(0, 12)} | winner ${result.output.winner.toUpperCase()}`);
}

const summary = deBlindScores(scored);
writeFileSync(
  out,
  `${JSON.stringify(
    {
      schemaVersion: "blind-score/1",
      provider: models.label,
      model: models.chat.model,
      promptVersion: BLIND_SCORE_PROMPT_VERSION,
      note: "LLM 预读，不替代 2 人人工盲评",
      summary,
      runs: results,
    },
    null,
    2
  )}\n`,
  "utf-8"
);
console.log(
  `summary: ${summary.pairs} 对；A0 胜 ${summary.wins.a0} / A1 胜 ${summary.wins.a1} / tie ${summary.wins.tie}；` +
    `overall Δ${summary.delta.overall >= 0 ? "+" : ""}${summary.delta.overall}`
);
console.log(`wrote ${out}（LLM 预读，不是 Go 结论）`);
