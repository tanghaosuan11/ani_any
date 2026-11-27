/** 同一 Knowledge 下比较「无 units / 有 units」的 ContentModel reason 文本；默认只生成盲评页，--score 才调模型。 */
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import type { SourceBundle } from "@aniany/contracts";
import { defineContentModelStage } from "@aniany/authoring";
import { readFrozenRun, readPayload } from "./lib/frozen-run";
import { buildBlindReview, type BlindReviewPair } from "./lib/blind-review";
import { BLIND_SCORE_PROMPT_VERSION, buildBlindScorePrompt, deBlindScores, PairScoreSchema } from "./lib/blind-score";
import { runModelExtraction } from "@aniany/authoring";
import { createRuntimeModels } from "./lib/llm";

function arg(name: string): string | undefined {
  const index = process.argv.indexOf(name);
  return index >= 0 ? process.argv[index + 1] : undefined;
}

const dir = arg("--dir") ?? "ai-runs";
const out = arg("--out") ?? "ai-runs/units-review";
const ids = (arg("--runs") ?? "").split(",").filter(Boolean);
if (ids.length === 0) {
  console.error("用法：pnpm director:units-review --runs id1,id2 [--score]");
  process.exit(1);
}
const score = process.argv.includes("--score");
const models = score ? createRuntimeModels() : undefined;
const stage = defineContentModelStage();
const pairs: BlindReviewPair[] = [];
const scored: Array<{ pair: Omit<BlindReviewPair, "file">; score: ReturnType<typeof PairScoreSchema.parse> }> = [];
mkdirSync(out, { recursive: true });

for (const [index, runId] of ids.entries()) {
  const run = readFrozenRun(dir, runId);
  const source = readPayload<SourceBundle>(run.runDir, run.manifest.outputs?.source);
  if (!run.knowledge || !source || (run.knowledge.explanationUnits?.length ?? 0) === 0) {
    console.log(`${runId} | 跳过：缺少 Knowledge/Source/units`);
    continue;
  }
  const { explanationUnits: _units, ...withoutUnits } = run.knowledge;
  const [withResult, withoutResult] = await Promise.all([
    stage.execute(undefined as never, { knowledge: run.knowledge, source }),
    stage.execute(undefined as never, { knowledge: withoutUnits, source }),
  ]);
  if (withResult.status !== "succeeded" || withoutResult.status !== "succeeded") {
    console.log(`${runId} | 跳过：ContentModel 执行失败`);
    continue;
  }
  const lines = (model: typeof withResult.output) =>
    (model.steps ?? [])
      .filter((step) => step.kind === "reason")
      .map((step) => {
        const refs = [...(step.claimRefs ?? []), ...(step.relationRefs ?? [])];
        return `${step.description ?? ""}${refs.length > 0 ? ` [${refs.join(", ")}]` : ""}`;
      });
  const built = buildBlindReview({
    runId,
    question: run.meta?.question ?? run.knowledge.conclusion?.answer ?? "",
    a0: lines(withoutResult.output),
    a1: lines(withResult.output),
  });
  const file = `review-${index + 1}.md`;
  writeFileSync(join(out, file), built.markdown, "utf-8");
  pairs.push({ file, ...built.pair });
  console.log(`${file} | ${runId.slice(0, 12)} | A0 ${built.pair.x === "a0" ? "X" : "Y"} / A1 ${built.pair.x === "a1" ? "X" : "Y"}`);
  if (models && built.pair) {
    const prompt = buildBlindScorePrompt({
      question: built.pair.question,
      x: built.pair.x === "a0" ? lines(withoutResult.output) : lines(withResult.output),
      y: built.pair.y === "a0" ? lines(withoutResult.output) : lines(withResult.output),
    });
    const result = await runModelExtraction(models.chat, prompt.system, prompt.user, PairScoreSchema);
    if (!result.ok) {
      console.log(`${runId} | 评分失败 ${result.failure.code}`);
      continue;
    }
    scored.push({ pair: built.pair, score: result.output });
    console.log(`${runId} | winner ${result.output.winner.toUpperCase()}`);
  }
}

writeFileSync(join(out, "key.json"), `${JSON.stringify({ schemaVersion: "units-review/1", pairs }, null, 2)}\n`, "utf-8");
if (models) {
  const summary = deBlindScores(scored);
  writeFileSync(
    join(out, "scores.json"),
    `${JSON.stringify({ schemaVersion: "units-review/1", provider: models.label, promptVersion: BLIND_SCORE_PROMPT_VERSION, summary, scored }, null, 2)}\n`,
    "utf-8"
  );
  console.log(
    `score: ${summary.pairs} 对；A0 胜 ${summary.wins.a0} / A1 胜 ${summary.wins.a1} / tie ${summary.wins.tie}；` +
      `overall Δ${summary.delta.overall >= 0 ? "+" : ""}${summary.delta.overall}`
  );
}
console.log(`wrote ${pairs.length} 对 → ${out}`);
