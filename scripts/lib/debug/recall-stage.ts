/**
 * 重调单个模型阶段：复制原运行，只强制该阶段重新调用模型，其余模型阶段沿用旧产物。
 *
 * 与原 run 分开存放（新建 runId），用来对比「同一输入、只换这一阶段的输出」。
 */
import { runPipeline } from "@aniany/pipeline";
import { createRuntimeModels } from "../llm";
import { buildWorkflow, profileFor } from "../profiles";
import { withoutDeferred } from "../progressive";
import { readRunMeta } from "../live-run";
import { copyRerunInputs } from "../rerun-copy";
import { finishRun, openRun } from "../run-artifacts";
import { runExclusive } from "../run-executor";
import { newRunId } from "../run-id";
import { AI_RUNS_DIR, isSafeRunId, runDir } from "../run-history";

export interface RecallResult {
  runId: string;
  status: string;
}

export function recallStage(
  sourceRunId: string,
  stageId: string,
  baseDir: string = AI_RUNS_DIR
): Promise<RecallResult> {
  return runExclusive(async () => {
    if (!isSafeRunId(sourceRunId)) throw new Error(`runId 不合法：${sourceRunId}`);
    const meta = readRunMeta(sourceRunId, baseDir);
    const models = createRuntimeModels();
    const profile = profileFor(meta.domain ?? "general");
    const raw = buildWorkflow(profile, {
      chat: models.chat,
      ...(models.figureModel ? { figureModel: models.figureModel } : {}),
      ...(models.scenarioChat ? { scenarioChat: models.scenarioChat } : {}),
    }, { stagingMode: meta.stagingMode ?? "legacy" });
    const incomplete = meta.enhancement && meta.enhancement.status !== "done" ? meta.enhancement.stages : [];
    const workflow = withoutDeferred(raw, new Set(incomplete));
    const stage = workflow.stages.find((candidate) => candidate.id === stageId);
    if (!stage) throw new Error(`未知阶段：${stageId}`);
    if (stage.kind !== "model") throw new Error(`阶段 ${stageId} 是确定性阶段，不需要重调模型`);

    const runId = newRunId();
    copyRerunInputs(runDir(sourceRunId, baseDir), runDir(runId, baseDir), runId);
    const opened = openRun(runId, { baseDir });
    const result = await runPipeline(opened.runtime, workflow, {
      seed: { question: meta.question, language: "zh" },
      runId,
      resumeRunId: sourceRunId,
      rerunStageIds: [stageId],
      reuseModelOutputs: true,
    });
    await finishRun({
      runId,
      opened,
      result,
      writePlayable: true,
      identity: {
        source: "rerun",
        parentRunId: sourceRunId,
        question: meta.question,
        createdAt: new Date().toISOString(),
        domain: profile.id,
        label: `${meta.label ?? profile.label} · 重调 ${stageId}`,
        ...(meta.model ? { model: meta.model } : {}),
        ...(meta.enhancement ? { enhancement: meta.enhancement } : {}),
      },
    });
    return { runId, status: result.manifest.status };
  });
}
