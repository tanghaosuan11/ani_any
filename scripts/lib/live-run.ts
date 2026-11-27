/**
 * 按当前代码现算一次历史运行（不调用模型、不落盘）：
 * 模型阶段（source / knowledge / figure-plan）复用 ai-runs/<runId>/ 里保存的产物，
 * 确定性阶段（content-model → direction → composition → compile）全部按当前代码重跑，结果只在内存里。
 *
 * 播放器打开「AI 历史」、命令行检查都走这里，改了代码后无需重新生成就能看到最新效果。
 */
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import type { CompiledArtifact, RunRequest } from "@aniany/contracts";
import type { ArtifactStore, PipelineRunManifest, WorkflowDefinition } from "@aniany/pipeline";
import type { ChatModel } from "@aniany/models";
import { FileArtifactStore, FileRunStore, InMemoryCacheStore, OverlayArtifactStore, OverlayRunStore, runPipeline } from "@aniany/pipeline";
import { buildWorkflow, profileFor } from "./profiles";
import { withAnswerStage } from "@aniany/workflow";
import { withoutDeferred } from "./progressive";
import { AI_RUNS_DIR, runAccess, runDir, type RunMeta } from "./run-history";

/** 占位模型：只复用模型阶段产物；被调用即说明复用失败，直接报错，避免悄悄消耗 token。 */
export const forbiddenModel: ChatModel = {
  id: "model.chat.forbidden",
  model: "rerun-no-model",
  promptVersion: "rerun",
  async generate() {
    throw new Error("模型阶段没有复用上次产物（输入或合同版本已变化），已中止以避免调用模型。");
  },
};

/**
 * 重放一次运行用的装配（模型全换成占位模型）。
 * 先播后补的增强还没完成（进行中 / 失败）时去掉这些阶段：它们没有可复用的产物，课程停在首个版本。
 */
export function replayWorkflow(meta: RunMeta): WorkflowDefinition {
  const workflow = buildWorkflow(
    profileFor(meta.domain ?? "general"),
    { chat: forbiddenModel, figureModel: forbiddenModel },
    {
      ...(meta.practice ? { practice: meta.practice } : {}),
      ...(meta.objects !== undefined ? { objects: meta.objects } : {}),
      ...(meta.knowledgeConcepts !== undefined ? { knowledgeConcepts: meta.knowledgeConcepts } : {}),
      ...(meta.hedgeUnverified !== undefined ? { hedgeUnverified: meta.hedgeUnverified } : {}),
      stagingMode: meta.stagingMode ?? "legacy",
    }
  );
  const incomplete = meta.enhancement && meta.enhancement.status !== "done" ? meta.enhancement.stages : [];
  const replay = withoutDeferred(workflow, new Set(incomplete));
  return meta.kind === "mixed" ? withAnswerStage(replay) : replay;
}

export function readRunMeta(runId: string, baseDir: string = AI_RUNS_DIR): RunMeta {
  const path = join(runDir(runId, baseDir), "meta.json");
  if (!existsSync(path)) throw new Error(`找不到运行 ${runId}（缺少 ${path}）`);
  const meta = JSON.parse(readFileSync(path, "utf-8")) as RunMeta;
  if (meta.stagingMode) return meta;
  // 旧 meta 没有 stagingMode：从 manifest 的 workflowId 推断，保证旧实验 run 仍可现算。
  const manifestPath = join(runDir(runId, baseDir), "runs", `${runId}.json`);
  if (!existsSync(manifestPath)) return meta;
  const manifest = JSON.parse(readFileSync(manifestPath, "utf-8")) as { workflowId?: string };
  return manifest.workflowId?.includes("scene-staging") ? { ...meta, stagingMode: "scene-staging" } : meta;
}

export interface LivePlayable {
  playable: string;
  ok: boolean;
  issues: CompiledArtifact["issues"];
}

export interface LiveRun {
  /** 本次现算的运行清单（只在内存里）。 */
  manifest: PipelineRunManifest;
  /** 读得到磁盘上的模型产物与内存里的现算产物。 */
  store: ArtifactStore;
}

/** 现算整条运行：返回内存里的清单与产物（供 inspect / studio 按阶段查看）。 */
export async function recomputeRun(runId: string, baseDir: string = AI_RUNS_DIR): Promise<LiveRun> {
  if (runAccess(runId, baseDir) !== "live") throw new Error(`运行 ${runId} 没有可现算的清单`);
  const meta = readRunMeta(runId, baseDir);
  const dir = runDir(runId, baseDir);
  const workflow = replayWorkflow(meta);
  const runtime = {
    store: new OverlayArtifactStore(new FileArtifactStore(dir)),
    runStore: new OverlayRunStore(new FileRunStore(dir)),
    cacheStore: new InMemoryCacheStore(),
  };
  const seed: RunRequest = { question: meta.question, language: "zh" };
  const result = await runPipeline(runtime, workflow, { seed, runId, resumeRunId: runId, reuseModelOutputs: true, rerunPureStages: true });
  return { manifest: result.manifest, store: runtime.store };
}

export async function computeRunPlayable(runId: string, baseDir: string = AI_RUNS_DIR): Promise<LivePlayable> {
  const { manifest, store } = await recomputeRun(runId, baseDir);
  const compileRef = manifest.outputs["compile"];
  if (!compileRef) {
    const failure = manifest.stageRuns.find((s) => s.status === "failed");
    throw new Error(`现算失败：${failure?.stageId ?? "?"} ${failure?.failure?.code ?? ""} ${failure?.failure?.message ?? ""}`.trim());
  }
  const compiled = (await store.read(compileRef)).payload as CompiledArtifact;
  return { playable: compiled.playable, ok: compiled.ok, issues: compiled.issues };
}
