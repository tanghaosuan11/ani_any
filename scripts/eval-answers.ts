/**
 * Answer / 单文档评测入口：逐题走 answer workflow，收集回答、引用与耗时，供人工抽看和回归对比。
 * 用法：pnpm eval:answers        # 读 scripts/eval/answer-questions.json，写 ai-runs/eval-answers-<时间>.json
 */
import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import type { AnswerBlock } from "@aniany/contracts";
import { generateAnswer } from "./lib/answer-run";
import { AI_RUNS_DIR } from "./lib/run-history";

interface AnswerEvalCase {
  id: string;
  kind: string;
  question?: string;
  document?: { id?: string; title?: string; format?: "text" | "markdown"; text: string };
  note?: string;
  expect?: { includes?: string[]; excludes?: string[]; citationsAtLeast?: number };
}

interface AnswerEvalRow {
  id: string;
  kind: string;
  note?: string;
  ok: boolean;
  runId?: string;
  ms?: number;
  citations?: number;
  answer?: string;
  error?: string;
  checks?: { ok: boolean; failures: string[] };
}

function normalized(text: string): string {
  return text.replace(/\s+/g, "").toLowerCase();
}

function checkAnswer(text: string, citations: number, expect: AnswerEvalCase["expect"]): { ok: boolean; failures: string[] } {
  const failures: string[] = [];
  const haystack = normalized(text);
  for (const value of expect?.includes ?? []) if (!haystack.includes(normalized(value))) failures.push(`缺少「${value}」`);
  for (const value of expect?.excludes ?? []) if (haystack.includes(normalized(value))) failures.push(`出现「${value}」`);
  if (expect?.citationsAtLeast !== undefined && citations < expect.citationsAtLeast) {
    failures.push(`引用 ${citations} 条，少于 ${expect.citationsAtLeast}`);
  }
  return { ok: failures.length === 0, failures };
}

function blockText(block: AnswerBlock): string {
  if (block.type === "list") return block.items.join("；");
  if (block.type === "paragraph" || block.type === "quote") return block.text;
  return block.label ?? block.sourceRef;
}

async function main(): Promise<void> {
  const file = join(import.meta.dirname, "eval", "answer-questions.json");
  const cases = JSON.parse(readFileSync(file, "utf-8")) as AnswerEvalCase[];
  if (cases.length === 0) throw new Error("评测题目为空");

  const rows: AnswerEvalRow[] = [];
  for (const item of cases) {
    const start = Date.now();
    try {
      const result = await generateAnswer({
        ...(item.question ? { question: item.question } : {}),
        ...(item.document
          ? {
              document: {
                ...(item.document.id ? { id: item.document.id } : {}),
                ...(item.document.title ? { title: item.document.title } : {}),
                text: item.document.text,
                format: item.document.format ?? "text",
              },
            }
          : {}),
      });
      const answer = result.answer.blocks.map(blockText).join("\n");
      const checks = checkAnswer(answer, result.answer.citations.length, item.expect);
      rows.push({
        id: item.id,
        kind: item.kind,
        ...(item.note ? { note: item.note } : {}),
        ok: true,
        runId: result.runId,
        ms: Date.now() - start,
        citations: result.answer.citations.length,
        answer,
        checks,
      });
      console.log(`${checks.ok ? "✓" : "✗"} ${item.id} · ${result.runId} · ${result.answer.citations.length} 条引用${checks.ok ? "" : ` · ${checks.failures.join("；")}`}`);
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      rows.push({ id: item.id, kind: item.kind, ...(item.note ? { note: item.note } : {}), ok: false, ms: Date.now() - start, error: message });
      console.error(`✗ ${item.id} · ${message}`);
    }
  }

  const out = join(AI_RUNS_DIR, `eval-answers-${new Date().toISOString().replace(/[:.]/g, "-").slice(0, 19)}.json`);
  writeFileSync(out, JSON.stringify(rows, null, 2), "utf-8");
  const passed = rows.filter((row) => row.ok).length;
  const failedChecks = rows.filter((row) => row.ok && row.checks && !row.checks.ok).length;
  console.log(`\n${passed}/${rows.length} 完成 · ${failedChecks} 个检查未通过 → ${out}`);
  if (passed < rows.length || failedChecks > 0) process.exitCode = 1;
}

main().catch((err) => {
  console.error(err instanceof Error ? err.message : String(err));
  process.exit(1);
});
