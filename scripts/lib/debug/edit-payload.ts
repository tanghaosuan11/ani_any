/**
 * 编辑模型阶段产物：dry-run 通过才落盘，并记录编辑历史。
 *
 * 模型阶段（source/knowledge/…）的产物在现算时无条件复用，确定性下游全部按当前代码重跑，
 * 所以写盘即生效，不需要 rerun。确定性阶段（content-model/direction/composition/compile）
 * 现算时会被覆盖，编辑没有意义，直接拒绝。
 *
 * dry-run 在内存 overlay 里跑一遍完整流水线，避免坏编辑污染 manifest / 播放器与产物不一致。
 */
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import type { ArtifactEnvelope, ArtifactRef } from "@aniany/contracts";
import type { RunEditEntry } from "@aniany/debug-contracts";
import {
  FileArtifactStore,
  FileRunStore,
  InMemoryCacheStore,
  OverlayArtifactStore,
  OverlayRunStore,
  runPipeline,
  type PipelineRunManifest,
} from "@aniany/pipeline";
import { readRunMeta, recomputeRun, replayWorkflow } from "../live-run";
import { runExclusive } from "../run-executor";
import { withRunLock } from "../run-lock";
import { stageSummaries } from "../run-artifacts";
import { AI_RUNS_DIR, isSafeRunId, recordRun, runDir } from "../run-history";
import { classifyImpact, runEditEntries, stageSnapshots, type StageSnapshot } from "@aniany/debug-core";
import type { EditHistoryEntry, EditPayloadResponse, StageImpact } from "../../../apps/debugger/src/types";

interface EditRecord {
  stageId: string;
  at: string;
  beforeRef: ArtifactRef;
  afterRef: ArtifactRef;
  /** 编辑前/后各阶段 hash 快照；旧记录没有。 */
  stagesBefore?: StageSnapshot[];
  stagesAfter?: StageSnapshot[];
}

const HISTORY_FILE = "edit-history.json";

function historyPath(runId: string, baseDir: string): string {
  return join(runDir(runId, baseDir), HISTORY_FILE);
}

function readHistory(runId: string, baseDir: string): EditRecord[] {
  const path = historyPath(runId, baseDir);
  if (!existsSync(path)) return [];
  try {
    const value = JSON.parse(readFileSync(path, "utf-8")) as unknown;
    return Array.isArray(value) ? (value as EditRecord[]) : [];
  } catch {
    return [];
  }
}

function appendHistory(runId: string, record: EditRecord, baseDir: string): void {
  const list = readHistory(runId, baseDir);
  list.push(record);
  writeFileSync(historyPath(runId, baseDir), JSON.stringify(list, null, 2), "utf-8");
}

export function stageImpact(runId: string, stageId: string, baseDir: string = AI_RUNS_DIR): StageImpact {
  if (!isSafeRunId(runId)) throw new Error(`runId 不合法：${runId}`);
  const workflow = replayWorkflow(readRunMeta(runId, baseDir));
  const stage = workflow.stages.find((candidate) => candidate.id === stageId);
  if (!stage) throw new Error(`未知阶段：${stageId}`);
  return {
    stageId,
    editable: stage.kind === "model",
    ...classifyImpact(workflow.stages, stageId),
    editCount: readHistory(runId, baseDir).filter((record) => record.stageId === stageId).length,
  };
}

async function dryRun(
  runId: string,
  stageId: string,
  envelope: ArtifactEnvelope<unknown>,
  baseDir: string
): Promise<EditPayloadResponse | undefined> {
  const dir = runDir(runId, baseDir);
  const runStore = new OverlayRunStore(new FileRunStore(dir));
  const store = new OverlayArtifactStore(new FileArtifactStore(dir));
  const manifest = await runStore.load(runId);
  if (!manifest) return { ok: false, error: `未找到运行 ${runId} 的清单` };
  const stageRun = manifest.stageRuns.find((run) => run.stageId === stageId);
  if (!stageRun?.outputRef) return { ok: false, error: `阶段 ${stageId} 没有产物（失败或跳过），无法编辑` };
  const ref = await store.put(envelope);
  stageRun.outputRef = ref;
  manifest.outputs[stageId] = ref;
  manifest.updatedAt = new Date().toISOString();
  await runStore.save(manifest);
  try {
    const result = await runPipeline(
      { store, runStore, cacheStore: new InMemoryCacheStore() },
      replayWorkflow(readRunMeta(runId, baseDir)),
      {
        seed: { question: readRunMeta(runId, baseDir).question, language: "zh" },
        runId,
        resumeRunId: runId,
        reuseModelOutputs: true,
        rerunPureStages: true,
      }
    );
    const failed = result.manifest.stageRuns.find((run) => run.status === "failed");
    if (failed) {
      return { ok: false, error: failed.failure?.message ?? "下游阶段失败", ...(failed.stageId ? { failedStageId: failed.stageId } : {}) };
    }
    if (!result.manifest.outputs.compile) return { ok: false, error: "下游没有产出 compile 产物" };
    return undefined;
  } catch (error) {
    return { ok: false, error: error instanceof Error ? error.message : String(error) };
  }
}

async function persist(
  runId: string,
  stageId: string,
  envelope: ArtifactEnvelope<unknown>,
  baseDir: string
): Promise<{ contentHash: string; playableUpdated: boolean }> {
  const dir = runDir(runId, baseDir);
  const runStore = new FileRunStore(dir);
  const manifest = await runStore.load(runId);
  if (!manifest) throw new Error(`未找到运行 ${runId} 的清单`);
  const stageRun = manifest.stageRuns.find((run) => run.stageId === stageId);
  if (!stageRun) throw new Error(`未找到阶段 ${stageId}`);
  const beforeRef = stageRun.outputRef;
  const before = stageSnapshots(manifest.stageRuns);

  const store = new FileArtifactStore(dir);
  const ref = await store.put(envelope);
  stageRun.outputRef = ref;
  manifest.outputs[stageId] = ref;
  manifest.updatedAt = new Date().toISOString();
  await runStore.save(manifest);
  // load 合并时 sidecar 优先于 manifest 投影，且 save 不会覆盖已存在的 sidecar：必须同步重写。
  const sidecarDir = join(dir, "stage-runs", runId);
  mkdirSync(sidecarDir, { recursive: true });
  writeFileSync(join(sidecarDir, `${stageRun.stageRunId}.json`), JSON.stringify({ runId, ...stageRun }, null, 2), "utf-8");

  const live = await syncDerived(runId, baseDir);
  if (beforeRef) {
    appendHistory(
      runId,
      {
        stageId,
        at: new Date().toISOString(),
        beforeRef,
        afterRef: ref,
        stagesBefore: before,
        ...(live ? { stagesAfter: stageSnapshots(live.stageRuns) } : {}),
      },
      baseDir
    );
  }
  return { contentHash: ref.contentHash, playableUpdated: live !== undefined };
}

/** 落盘后同步派生数据：playable.json、meta 的阶段摘要与编译状态。现算失败时保留旧 playable。 */
async function syncDerived(runId: string, baseDir: string): Promise<PipelineRunManifest | undefined> {
  const dir = runDir(runId, baseDir);
  try {
    const live = await recomputeRun(runId, baseDir);
    const compileRef = live.manifest.outputs.compile;
    if (!compileRef) return undefined;
    const compiled = (await live.store.read(compileRef)).payload as { playable?: unknown; ok?: unknown };
    if (typeof compiled.playable === "string") writeFileSync(join(dir, "playable.json"), compiled.playable, "utf-8");
    const meta = readRunMeta(runId, baseDir);
    meta.stages = stageSummaries(live.manifest);
    meta.status = live.manifest.status;
    if (typeof compiled.ok === "boolean") meta.compiledOk = compiled.ok;
    if (typeof compiled.playable === "string") {
      const duration = (JSON.parse(compiled.playable) as { duration?: unknown }).duration;
      if (typeof duration === "number") meta.durationMs = duration;
    }
    recordRun(meta, baseDir);
    return live.manifest;
  } catch {
    return undefined;
  }
}

export function updateStagePayload(
  runId: string,
  stageId: string,
  payload: unknown,
  options: { force?: boolean } = {},
  baseDir: string = AI_RUNS_DIR
): Promise<EditPayloadResponse> {
  return runExclusive(() =>
    withRunLock(
      runId,
      async () => {
        if (!isSafeRunId(runId)) throw new Error(`runId 不合法：${runId}`);
        const meta = readRunMeta(runId, baseDir);
        const workflow = replayWorkflow(meta);
        const stage = workflow.stages.find((candidate) => candidate.id === stageId);
        if (!stage) throw new Error(`未知阶段：${stageId}`);
        if (stage.kind !== "model") {
          throw new Error(`阶段 ${stageId} 是确定性阶段：打开运行时会按当前代码重算，编辑它的产物不会生效`);
        }

        const dir = runDir(runId, baseDir);
        const manifest = await new FileRunStore(dir).load(runId);
        if (!manifest) throw new Error(`未找到运行 ${runId} 的清单`);
        const stageRun = manifest.stageRuns.find((run) => run.stageId === stageId);
        if (!stageRun?.outputRef) throw new Error(`阶段 ${stageId} 没有产物（失败或跳过），无法编辑`);

        const store = new FileArtifactStore(dir);
        const previous = await store.read(stageRun.outputRef);
        const envelope: ArtifactEnvelope<unknown> = { ...previous, payload };

        if (options.force !== true) {
          const failure = await dryRun(runId, stageId, envelope, baseDir);
          if (failure) return failure;
        }

        const { contentHash, playableUpdated } = await persist(runId, stageId, envelope, baseDir);
        return { ok: true, stageId, contentHash, playableUpdated };
      },
      { baseDir }
    )
  );
}

export function revertStagePayload(
  runId: string,
  stageId: string,
  baseDir: string = AI_RUNS_DIR
): Promise<EditPayloadResponse> {
  return runExclusive(() =>
    withRunLock(
      runId,
      async () => {
        if (!isSafeRunId(runId)) throw new Error(`runId 不合法：${runId}`);
        const record = [...readHistory(runId, baseDir)].reverse().find((item) => item.stageId === stageId);
        if (!record) return { ok: false, error: `阶段 ${stageId} 没有可撤销的编辑记录` };
        const store = new FileArtifactStore(runDir(runId, baseDir));
        const envelope = await store.read(record.beforeRef);
        const { contentHash, playableUpdated } = await persist(runId, stageId, envelope, baseDir);
        return { ok: true, stageId, contentHash, playableUpdated };
      },
      { baseDir }
    )
  );
}

/** 阶段的编辑历史（时间升序，index 用于回滚）。 */
export function stageHistory(runId: string, stageId: string, baseDir: string = AI_RUNS_DIR): EditHistoryEntry[] {
  if (!isSafeRunId(runId)) throw new Error(`runId 不合法：${runId}`);
  return readHistory(runId, baseDir)
    .filter((record) => record.stageId === stageId)
    .map((record) => ({ at: record.at, before: record.beforeRef.contentHash, after: record.afterRef.contentHash }));
}

/** 回滚到第 index 条编辑记录之前（0 起）。 */
export function revertStagePayloadTo(
  runId: string,
  stageId: string,
  index: number,
  baseDir: string = AI_RUNS_DIR
): Promise<EditPayloadResponse> {
  return runExclusive(() =>
    withRunLock(
      runId,
      async () => {
        if (!isSafeRunId(runId)) throw new Error(`runId 不合法：${runId}`);
        const records = readHistory(runId, baseDir).filter((record) => record.stageId === stageId);
        const record = records[index];
        if (!record) return { ok: false, error: `阶段 ${stageId} 没有第 ${index + 1} 条编辑记录` };
        const store = new FileArtifactStore(runDir(runId, baseDir));
        const envelope = await store.read(record.beforeRef);
        const { contentHash, playableUpdated } = await persist(runId, stageId, envelope, baseDir);
        return { ok: true, stageId, contentHash, playableUpdated };
      },
      { baseDir }
    )
  );
}

/** 整个 run 的编辑记录（时间升序），带每次编辑影响的阶段。 */
export function runEditHistory(runId: string, baseDir: string = AI_RUNS_DIR): RunEditEntry[] {
  if (!isSafeRunId(runId)) throw new Error(`runId 不合法：${runId}`);
  return runEditEntries(
    readHistory(runId, baseDir).map((record) => ({
      stageId: record.stageId,
      at: record.at,
      before: record.beforeRef.contentHash,
      after: record.afterRef.contentHash,
      ...(record.stagesBefore ? { stagesBefore: record.stagesBefore } : {}),
      ...(record.stagesAfter ? { stagesAfter: record.stagesAfter } : {}),
    }))
  );
}
