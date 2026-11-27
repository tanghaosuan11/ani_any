/**
 * 用已有运行的模型产物重跑确定性阶段（rerunFrom），不调用任何模型。CLI（pnpm rerun）与 Studio 共用。
 *
 * 默认原运行保持不变：把原运行的产物与清单复制到新的 ai-runs/<newRunId>/，在新目录里恢复并重跑；
 * inPlace 时原地重算（模型产物照样复用，不新建运行目录）。
 */
import type { RunRequest } from "@aniany/contracts";
import { runPipeline, type RunResult } from "@aniany/pipeline";
import { readRunMeta as readMeta, replayWorkflow } from "./live-run";
import { profileFor } from "./profiles";
import { copyRerunInputs } from "./rerun-copy";
import { finishRun, identityOf, openRun } from "./run-artifacts";
import { runExclusive } from "./run-executor";
import { newRunId } from "./run-id";
import { runDir } from "./run-history";

export interface RerunOptions {
  /** 从哪个阶段往下重跑（默认 direction）。 */
  from?: string;
  inPlace?: boolean;
}

export function rerunRun(sourceRunId: string, options: RerunOptions = {}): Promise<{ runId: string; result: RunResult }> {
  return runExclusive(() => rerunRunOnce(sourceRunId, options));
}

async function rerunRunOnce(sourceRunId: string, options: RerunOptions): Promise<{ runId: string; result: RunResult }> {
  const from = options.from ?? "direction";
  const inPlace = options.inPlace === true;
  const meta = readMeta(sourceRunId);
  // 原地重算：恢复用的旧清单在开始时就已读入，产物按内容寻址，覆盖同一运行是安全的。
  const runId = inPlace ? sourceRunId : newRunId();
  const outDir = runDir(runId);
  if (!inPlace) copyRerunInputs(runDir(sourceRunId), outDir, runId);

  const profile = profileFor(meta.domain ?? "general");
  const workflow = replayWorkflow(meta);
  const seed: RunRequest = { question: meta.question, language: "zh" };
  const opened = openRun(runId);
  // reuseModelOutputs：显式允许模型阶段沿用旧产物（即使 prompt 已升级）；确定性阶段版本变化仍会重跑。
  const result = await runPipeline(opened.runtime, workflow, { seed, runId, resumeRunId: sourceRunId, rerunFrom: from, reuseModelOutputs: true });
  await finishRun({
    runId,
    opened,
    result,
    writePlayable: true,
    identity: {
      ...(inPlace ? identityOf(meta) : {}),
      source: inPlace ? meta.source : "rerun",
      ...(inPlace ? {} : { parentRunId: sourceRunId }),
      question: meta.question,
      createdAt: inPlace ? meta.createdAt : new Date().toISOString(),
      domain: profile.id,
      label: inPlace ? (meta.label ?? profile.label) : `${meta.label ?? profile.label} · 重跑`,
      ...(meta.model ? { model: meta.model } : {}),
      ...(meta.practice ? { practice: meta.practice } : {}),
      ...(meta.objects !== undefined ? { objects: meta.objects } : {}),
      // 增强没完成的运行重跑后仍缺这些阶段，后续现算要据此去掉它们。
      ...(meta.enhancement ? { enhancement: meta.enhancement } : {}),
    },
  });

  return { runId, result };
}
