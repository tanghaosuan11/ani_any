/** 运行落盘共用逻辑：打开运行目录、读编译产物、写 playable.json 与历史。 */
import { writeFileSync } from "node:fs";
import { join } from "node:path";
import type { AnswerDocument, CompiledArtifact, CoverageReport } from "@aniany/contracts";
import {
  FileArtifactStore,
  FileBuildSnapshotStore,
  FilePlayableStore,
  FilePublicationStore,
  FileRunStore,
  InMemoryCacheStore,
  PartitionedArtifactStore,
  type ArtifactStore,
  type BuildSnapshotStore,
  type PipelineRunManifest,
  type PipelineRuntime,
  type PlayableStore,
  type PublicationStore,
  type RunResult,
} from "@aniany/pipeline";
import { AI_RUNS_DIR, recordRun, runDir, type RunMeta, type RunStageSummary } from "./run-history";

export interface OpenedRun {
  /** 运行目录（仓库根下的 ai-runs/<runId>，与从哪个目录启动无关）。 */
  outDir: string;
  baseDir: string;
  runtime: PipelineRuntime;
  /** 持久化 Artifact 存储（不含内存 overlay），供发布 GC 使用。 */
  artifacts: ArtifactStore;
  buildSnapshots: BuildSnapshotStore;
  playables: PlayableStore;
  publications: PublicationStore;
}

/**
 * 打开运行目录并建好运行时。
 * modelStageIds 给出时只把这些阶段的产物落盘（其余可随时按当前代码现算），否则全部落盘。
 */
export function openRun(runId: string, options: { durableStageIds?: ReadonlySet<string>; baseDir?: string } = {}): OpenedRun {
  const baseDir = options.baseDir ?? AI_RUNS_DIR;
  const outDir = runDir(runId, baseDir);
  const files = new FileArtifactStore(outDir);
  const store = options.durableStageIds ? new PartitionedArtifactStore(files, new Set(options.durableStageIds)) : files;
  return {
    outDir,
    baseDir,
    runtime: { store, runStore: new FileRunStore(outDir), cacheStore: new InMemoryCacheStore() },
    artifacts: files,
    buildSnapshots: new FileBuildSnapshotStore(outDir),
    playables: new FilePlayableStore(outDir),
    publications: new FilePublicationStore(outDir),
  };
}

/** 阶段摘要（所有入口同一组字段；失败原因与产物哈希都保留，便于在历史里排查）。 */
export function stageSummaries(manifest: PipelineRunManifest): RunStageSummary[] {
  return manifest.stageRuns.map((s) => ({
    stageId: s.stageId,
    status: s.status,
    attempts: s.attempts,
    repairs: s.repairs,
    ...(s.failure ? { failure: s.failure } : {}),
    ...(s.outputRef?.contentHash ? { contentHash: s.outputRef.contentHash } : {}),
  }));
}

export async function readCompiled(store: ArtifactStore, result: RunResult): Promise<CompiledArtifact | undefined> {
  const ref = result.outputs["compile"];
  return ref ? ((await store.read(ref)).payload as CompiledArtifact) : undefined;
}

export async function readAnswer(store: ArtifactStore, result: RunResult): Promise<AnswerDocument | undefined> {
  const ref = result.outputs["answer"];
  return ref ? ((await store.read(ref)).payload as AnswerDocument) : undefined;
}

export async function readCoverage(store: ArtifactStore, result: RunResult): Promise<CoverageReport | undefined> {
  const ref = result.outputs["coverage"];
  return ref ? ((await store.read(ref)).payload as CoverageReport) : undefined;
}

/**
 * 发布门禁：strict 时覆盖检查有 error 就拒绝发布（返回原因），report（缺省）只记录不拒绝。
 * 设置来自环境变量 ANIANY_COVERAGE_GATE（strict | report）。
 */
export function coverageGate(report: CoverageReport | undefined, mode: string | undefined = process.env.ANIANY_COVERAGE_GATE): string | undefined {
  if (mode !== "strict" || !report || report.status === "pass") return undefined;
  const errors = report.diagnostics.filter((d) => d.severity === "error");
  return `覆盖检查不通过：${errors.map((d) => d.message).join("；")}`;
}

function durationOf(compiled: CompiledArtifact | undefined): number | undefined {
  if (!compiled) return undefined;
  const duration = (JSON.parse(compiled.playable) as { duration?: unknown }).duration;
  return typeof duration === "number" ? duration : 0;
}

/** 入口自己决定的运行标识（状态、编译结果、时长、阶段摘要由 finishRun 统一填）。 */
export type RunIdentity = Omit<RunMeta, "runId" | "status" | "compiledOk" | "durationMs" | "stages">;

/** 已有运行的标识（去掉由 finishRun 重新计算的字段），原地重算时沿用。 */
export function identityOf(meta: RunMeta): RunIdentity {
  const identity: Partial<RunMeta> = { ...meta };
  for (const key of ["runId", "status", "compiledOk", "durationMs", "stages"] as const) delete identity[key];
  return identity as RunIdentity;
}

/**
 * 运行结束：按需写 playable.json，并写 meta.json + 历史索引。
 * writePlayable=false 用于「只落模型阶段」的运行（打开历史时现算，不保存编译结果）。
 */
export async function finishRun(opts: {
  runId: string;
  opened: OpenedRun;
  result: RunResult;
  identity: RunIdentity;
  writePlayable: boolean;
}): Promise<{ compiled?: CompiledArtifact; answer?: AnswerDocument; durationMs?: number; meta: RunMeta }> {
  const compiled = await readCompiled(opts.opened.runtime.store, opts.result);
  const answer = await readAnswer(opts.opened.runtime.store, opts.result);
  if (compiled && opts.writePlayable) writeFileSync(join(opts.opened.outDir, "playable.json"), compiled.playable, "utf-8");
  if (answer) writeFileSync(join(opts.opened.outDir, "answer.json"), JSON.stringify(answer, null, 2), "utf-8");
  const durationMs = durationOf(compiled);
  const coverage = await readCoverage(opts.opened.runtime.store, opts.result);
  const answerRef = opts.result.outputs["answer"];
  const meta: RunMeta = {
    ...opts.identity,
    runId: opts.runId,
    status: opts.result.manifest.status,
    ...(answer && compiled ? { kind: "mixed" as const } : answer ? { kind: "answer" as const } : compiled ? { kind: "lesson" as const } : {}),
    ...(compiled ? { compiledOk: compiled.ok } : {}),
    ...(answerRef && answer ? { answer: { id: answer.id, contentHash: answerRef.contentHash } } : {}),
    ...(durationMs !== undefined ? { durationMs } : {}),
    stages: stageSummaries(opts.result.manifest),
    ...(coverage ? { coverage: { status: coverage.status, errors: coverage.diagnostics.filter((d) => d.severity === "error").length } } : {}),
  };
  recordRun(meta, opts.opened.baseDir);
  return {
    ...(compiled ? { compiled } : {}),
    ...(answer ? { answer } : {}),
    ...(durationMs !== undefined ? { durationMs } : {}),
    meta,
  };
}
