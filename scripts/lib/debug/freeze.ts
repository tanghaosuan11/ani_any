import { copyFileSync, existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import type { PipelineRunManifest } from "@aniany/pipeline";
import { readRunMeta, replayWorkflow } from "../live-run";
import { isSafeRunId, runDir } from "../run-history";

/**
 * 把一次真实运行冻结成回归 fixture：只复制清单、精简的 meta，以及模型阶段产物。
 * 确定性阶段在回归测试里按当前代码现算，不落盘。
 *
 * CLI（pnpm freeze-run）和 Studio 的“冻结”按钮共用这一份逻辑。
 */

export interface FreezeOptions {
  /** 运行目录的根；默认 ai-runs/。 */
  baseDir?: string;
  /** fixture 输出根；默认 tests/fixtures/runs/。 */
  fixturesDir?: string;
}

export interface FreezeResult {
  runId: string;
  target: string;
  copied: string[];
}

export function freezeRun(runId: string, options: FreezeOptions = {}): FreezeResult {
  if (!isSafeRunId(runId)) throw new Error(`runId 不合法：${runId}`);
  const fixturesDir = options.fixturesDir ?? join(process.cwd(), "tests", "fixtures", "runs");
  const baseDir = options.baseDir;
  const source = baseDir ? runDir(runId, baseDir) : runDir(runId);
  const meta = baseDir ? readRunMeta(runId, baseDir) : readRunMeta(runId);
  const manifest = JSON.parse(readFileSync(join(source, "runs", `${runId}.json`), "utf-8")) as PipelineRunManifest;
  const workflow = replayWorkflow(meta);
  const modelStages = new Set(workflow.stages.filter((stage) => stage.kind === "model").map((stage) => stage.id));

  const target = join(fixturesDir, runId);
  mkdirSync(join(target, "runs"), { recursive: true });
  mkdirSync(join(target, "artifacts"), { recursive: true });
  writeFileSync(
    join(target, "meta.json"),
    JSON.stringify(
      {
        runId,
        source: meta.source,
        question: meta.question,
        createdAt: meta.createdAt,
        status: meta.status,
        domain: meta.domain,
        ...(meta.enhancement ? { enhancement: meta.enhancement } : {}),
      },
      null,
      2
    ),
    "utf-8"
  );
  copyFileSync(join(source, "runs", `${runId}.json`), join(target, "runs", `${runId}.json`));

  const copied: string[] = [];
  for (const run of manifest.stageRuns) {
    if (!modelStages.has(run.stageId) || !run.outputRef) continue;
    const file = `${run.outputRef.contentHash}.json`;
    const from = join(source, "artifacts", file);
    if (!existsSync(from)) throw new Error(`${runId}：找不到 ${run.stageId} 的产物 ${file}`);
    copyFileSync(from, join(target, "artifacts", file));
    copied.push(run.stageId);
  }

  return { runId, target, copied };
}
