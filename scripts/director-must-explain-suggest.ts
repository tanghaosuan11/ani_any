/** LLM 生成 must-explain 建议；不是人工预注册，不能直接当门禁结果。 */
import { writeFileSync } from "node:fs";
import { join } from "node:path";
import { runModelExtraction } from "@aniany/authoring";
import type { FrozenBaseline } from "./lib/director-baseline";
import { readFrozenRun, readJson } from "./lib/frozen-run";
import { createRuntimeModels } from "./lib/llm";
import {
  buildMustExplainPrompt,
  MUST_EXPLAIN_PROMPT_VERSION,
  MustExplainSuggestionSchema,
  mustExplainPromptInput,
  validateSuggestion,
} from "./lib/must-explain-suggest";

function arg(name: string): string | undefined {
  const index = process.argv.indexOf(name);
  return index >= 0 ? process.argv[index + 1] : undefined;
}

const baseline = arg("--baseline") ?? "ai-runs/director-baseline";
const out = arg("--out") ?? "ai-runs/must-explain.suggested.json";
const manifest = readJson<FrozenBaseline>(join(baseline, "manifest.json"));
if (!manifest) {
  console.error(`${baseline} 缺少 manifest.json`);
  process.exit(1);
}
const models = createRuntimeModels();
console.log(`model: ${models.label}；prompt ${MUST_EXPLAIN_PROMPT_VERSION}`);

const runs: Array<{
  runId: string;
  question: string;
  claimIds: string[];
  rationale: Record<string, string>;
  dropped: string[];
  error?: string;
}> = [];
for (const frozen of manifest.runs) {
  const run = readFrozenRun(baseline, frozen.runId);
  if (!run.knowledge) {
    runs.push({ runId: frozen.runId, question: frozen.question, claimIds: [], rationale: {}, dropped: [], error: "缺少 Knowledge" });
    continue;
  }
  const question = run.meta?.question ?? frozen.question;
  const prompt = buildMustExplainPrompt(mustExplainPromptInput(question, run.knowledge));
  const result = await runModelExtraction(models.chat, prompt.system, prompt.user, MustExplainSuggestionSchema);
  if (!result.ok) {
    runs.push({ runId: frozen.runId, question, claimIds: [], rationale: {}, dropped: [], error: result.failure.code });
    console.log(`${frozen.runId.slice(0, 12)} | 模型失败 ${result.failure.code}`);
    continue;
  }
  const checked = validateSuggestion(result.output, new Set(run.knowledge.claims.map((claim) => claim.id)));
  runs.push({ runId: frozen.runId, question, ...checked });
  console.log(
    `${frozen.runId.slice(0, 12)} | ${checked.claimIds.join(",") || "空"}${checked.dropped.length > 0 ? ` | 丢弃 ${checked.dropped.join(",")}` : ""}`
  );
}

const payload = {
  schemaVersion: "must-explain-suggested/1",
  provider: models.label,
  model: models.chat.model,
  promptVersion: MUST_EXPLAIN_PROMPT_VERSION,
  runs,
};
writeFileSync(out, `${JSON.stringify(payload, null, 2)}\n`, "utf-8");
const lines = [
  "# Must-explain LLM 建议",
  "",
  "不是人工预注册；需人工确认后才能写入 `must-explain.json`。",
  "",
];
for (const run of runs) {
  lines.push(`## ${run.runId} · ${run.question}`, "");
  if (run.error) lines.push(`- 失败：${run.error}`, "");
  else if (run.claimIds.length === 0) lines.push("- 无有效建议", "");
  else {
    for (const id of run.claimIds) lines.push(`- ${id}：${run.rationale[id] ?? "（无说明）"}`);
    if (run.dropped.length > 0) lines.push(`- 已丢弃未知 id：${run.dropped.join(", ")}`);
    lines.push("");
  }
}
writeFileSync(out.replace(/\.json$/i, ".md"), `${lines.join("\n")}\n`, "utf-8");
console.log(`wrote ${out}（${runs.length} 条；需人工签字）`);
