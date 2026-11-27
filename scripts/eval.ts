/**
 * 评测集：用真实模型逐题生成一遍，自动汇总每题的质量与耗时信号，标出需要人看的题。
 *
 * 用法：
 *   pnpm eval                  # 跑 scripts/eval/questions.json 全部题目（真实模型，逐题串行）
 *   pnpm eval --only a,b       # 只跑指定 id
 *
 * 不进 pnpm test（要调用模型、耗时数分钟）。报告写到 ai-runs/eval-<时间>.json / .md（不进版本库）。
 */
import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import type { CompiledArtifact, CoverageReport, Diagnostic, KnowledgePack, ScenarioBundle } from "@aniany/contracts";
import { generatePlayable } from "./lib/generate-playable";
import { recomputeRun } from "./lib/live-run";
import { AI_RUNS_DIR } from "./lib/run-history";

interface EvalQuestion {
  id: string;
  kind: string;
  question: string;
  /** 同时产出 answer + playable。 */
  mixed?: boolean;
}

interface EvalRow {
  id: string;
  kind: string;
  runId?: string;
  error?: string;
  domain?: string;
  totalSec?: number;
  /** 先播后补：首个可播版本耗时。没有 preview 时为空。 */
  firstPlayableSec?: number;
  slowest?: string;
  reasoningTokens?: number;
  lessonSec?: number;
  scenes?: number;
  compile?: { errors: string[]; warnings: string[] };
  coverage?: { status: string; errors: string[] };
  verification?: string[];
  scenario?: { panels: number; markConflicts: number; fixes: number };
  knowledge?: { uncertainties: number; serious: number; confidence?: string };
  /** mixed 运行的回答规模。 */
  answer?: { blocks: number; citations: number };
  contentWarnings?: string[];
  /** 需要人看的原因（为空 = 自动检查都过了）。 */
  flags: string[];
}

/** 耗时超过这么多秒标出来（当前目标：一分钟内出课）。 */
const SLOW_SECONDS = 90;

const codes = (list: Diagnostic[], ...severities: Diagnostic["severity"][]) => list.filter((d) => severities.includes(d.severity)).map((d) => d.code);

async function evaluate(item: EvalQuestion): Promise<EvalRow> {
  const row: EvalRow = { id: item.id, kind: item.kind, flags: [] };
  let generated;
  try {
    generated = await generatePlayable({ question: item.question, onPreview: () => undefined, ...(item.mixed ? { mixed: true } : {}) });
  } catch (err) {
    row.error = err instanceof Error ? err.message : String(err);
    row.flags.push("生成失败");
    return row;
  }
  row.runId = generated.runId;
  row.domain = generated.label;
  row.totalSec = Math.round(generated.timing.totalMs / 1000);
  if (generated.timing.firstPlayableMs !== undefined) row.firstPlayableSec = Math.round(generated.timing.firstPlayableMs / 1000);
  const slow = [...generated.timing.stages].sort((a, b) => b.ms - a.ms)[0];
  if (slow) row.slowest = `${slow.stageId} ${Math.round(slow.ms / 1000)}s`;
  row.reasoningTokens = generated.timing.tokens.reasoning;
  if (generated.answer) row.answer = { blocks: generated.answer.blocks.length, citations: generated.answer.citations.length };
  if (item.mixed && !generated.answer) row.flags.push("mixed 缺少回答");

  const { manifest, store } = await recomputeRun(generated.runId);
  const read = async <T>(stageId: string): Promise<T | undefined> => {
    const ref = manifest.outputs[stageId];
    return ref ? ((await store.read(ref)).payload as T) : undefined;
  };
  const compiled = await read<CompiledArtifact>("compile");
  const coverage = await read<CoverageReport>("coverage");
  const verification = await read<{ diagnostics: Diagnostic[] }>("verification");
  const scenario = await read<ScenarioBundle>("scenario");
  const knowledge = await read<KnowledgePack>("knowledge");
  const contentRef = manifest.outputs["content-model"];
  const contentDiagnostics = contentRef ? (await store.read(contentRef)).diagnostics : [];

  if (compiled) {
    const playable = JSON.parse(compiled.playable) as { duration: number; timeline: Array<{ kind: string; nodeId?: string; sceneId: string }> };
    row.lessonSec = Math.round(playable.duration / 1000);
    row.scenes = new Set(playable.timeline.filter((e) => e.kind === "show" && e.nodeId?.startsWith("scene:")).map((e) => e.sceneId)).size;
    row.compile = { errors: codes(compiled.issues, "error", "blocking"), warnings: codes(compiled.issues, "warning") };
  }
  if (coverage) row.coverage = { status: coverage.status, errors: codes(coverage.diagnostics, "error") };
  if (verification) row.verification = codes(verification.diagnostics, "error", "warning");
  if (scenario) {
    const diagnostics = scenario.diagnostics ?? [];
    const markConflicts = diagnostics.filter((d) => d.code === "SCENARIO_MARK_CONFLICT").length;
    row.scenario = { panels: scenario.panels.length, markConflicts, fixes: diagnostics.filter((d) => d.code === "SCENARIO_FIXED").length };
  }
  if (knowledge) {
    row.knowledge = {
      uncertainties: knowledge.uncertainties.length,
      serious: knowledge.uncertainties.filter((u) => u.severity !== "info").length,
      ...(knowledge.conclusion?.confidence ? { confidence: knowledge.conclusion.confidence } : {}),
    };
  }
  row.contentWarnings = codes(contentDiagnostics, "warning", "error");

  if (row.compile && row.compile.errors.length > 0) row.flags.push(`编译错误 ${row.compile.errors.join(",")}`);
  if (row.compile && row.compile.warnings.length > 0) row.flags.push(`编译警告 ${[...new Set(row.compile.warnings)].join(",")}`);
  if (row.coverage?.status === "fail") row.flags.push(`覆盖不通过 ${row.coverage.errors.join(",")}`);
  if (row.verification && row.verification.length > 0) row.flags.push(`溯源 ${[...new Set(row.verification)].join(",")}`);
  if (row.scenario && row.scenario.markConflicts > 0) row.flags.push(`情景勾叉兜底 ${row.scenario.markConflicts}`);
  if (row.contentWarnings.length > 0) row.flags.push(`内容警告 ${[...new Set(row.contentWarnings)].join(",")}`);
  if ((row.firstPlayableSec ?? row.totalSec ?? 0) > SLOW_SECONDS) row.flags.push(`慢 ${row.firstPlayableSec ?? row.totalSec}s`);
  // 只看 warning 及以上：info 级的不确定项多是「按理想情况处理」之类的前提说明，与高置信不矛盾。
  if (row.knowledge && row.knowledge.serious > 0 && row.knowledge.confidence === "high") row.flags.push("有严重不确定项却自称高置信");
  return row;
}

function markdown(rows: EvalRow[], startedAt: string): string {
  const lines = [
    `# 评测报告 ${startedAt}`,
    "",
    `通过自动检查 ${rows.filter((r) => r.flags.length === 0).length} / ${rows.length} 题；生成失败 ${rows.filter((r) => r.error).length} 题。`,
    "",
    "| 题 | 类型 | 领域 | 首播 | 总耗时 | 最慢阶段 | 课长 | 幕 | 回答 | 情景面板 | 需要看 |",
    "|---|---|---|---|---|---|---|---|---|---|---|",
    ...rows.map((r) =>
      `| ${r.id} | ${r.kind} | ${r.domain ?? "—"} | ${r.firstPlayableSec !== undefined ? `${r.firstPlayableSec}s` : "—"} | ${r.totalSec !== undefined ? `${r.totalSec}s` : "—"} | ${r.slowest ?? "—"} | ${r.lessonSec !== undefined ? `${r.lessonSec}s` : "—"} | ${r.scenes ?? "—"} | ${r.answer ? `${r.answer.blocks} 块 / ${r.answer.citations} 引用` : "—"} | ${r.scenario ? `${r.scenario.panels}（修复 ${r.scenario.fixes}）` : "—"} | ${r.flags.length > 0 ? r.flags.join("；") : "—"}${r.error ? `：${r.error.slice(0, 80)}` : ""} |`
    ),
    "",
    "运行 id 见 JSON 报告；在播放器「AI 历史」里可直接打开对应课程。",
  ];
  return lines.join("\n") + "\n";
}

async function main(): Promise<void> {
  const args = process.argv.slice(2);
  const onlyIdx = args.indexOf("--only");
  const only = onlyIdx >= 0 ? new Set((args[onlyIdx + 1] ?? "").split(",").filter(Boolean)) : undefined;
  const questions = (JSON.parse(readFileSync(join(process.cwd(), "scripts", "eval", "questions.json"), "utf-8")) as EvalQuestion[]).filter(
    (q) => !only || only.has(q.id)
  );
  const startedAt = new Date().toISOString().replace(/[:.]/g, "-").slice(0, 19);
  const rows: EvalRow[] = [];
  for (const item of questions) {
    process.stdout.write(`… ${item.id}（${item.kind}）\n`);
    const row = await evaluate(item);
    rows.push(row);
    process.stdout.write(`  ${row.flags.length === 0 ? "通过" : `需要看：${row.flags.join("；")}`}${row.totalSec !== undefined ? `（首播 ${row.firstPlayableSec ?? "—"}s / 总 ${row.totalSec}s）` : ""}\n`);
  }
  const base = join(AI_RUNS_DIR, `eval-${startedAt}`);
  writeFileSync(`${base}.json`, JSON.stringify(rows, null, 2), "utf-8");
  const md = markdown(rows, startedAt);
  writeFileSync(`${base}.md`, md, "utf-8");
  console.log(`\n${md}\n报告：${base}.md`);
}

main().catch((err) => {
  console.error(err instanceof Error ? err.message : err);
  process.exit(1);
});
