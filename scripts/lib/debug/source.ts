import { readFileSync } from "node:fs";
import { join } from "node:path";
import type { ArtifactEnvelope, ArtifactRef } from "@aniany/contracts";
import { FileArtifactStore, FileRunStore, type ArtifactStore, type PipelineRunManifest } from "@aniany/pipeline";
import { buildGraph, traceNode } from "@aniany/debug-core";
import { recomputeRun } from "../live-run";
import { AI_RUNS_DIR, isSafeRunId, listPlayableRuns, runDir, type RunMeta } from "../run-history";
import { diffManifests } from "./diff";
import type {
  DiffResult,
  ManifestView,
  Recordings,
  RunDetail,
  RunMetaView,
  RunMode,
  RunSummary,
  StageDetail,
  StageInputView,
  StageRunView,
  Timing,
  TraceResult,
} from "../../../apps/debugger/src/types";

interface Session {
  detail: RunDetail;
  store: ArtifactStore;
}

interface OpenOptions {
  refresh?: boolean;
  mode?: "auto" | "disk";
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function readJson<T>(path: string): T | undefined {
  try {
    return JSON.parse(readFileSync(path, "utf-8")) as T;
  } catch {
    return undefined;
  }
}

function errorOf(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

function toManifestView(manifest: PipelineRunManifest): ManifestView {
  return {
    runId: manifest.runId,
    workflowId: manifest.workflowId,
    workflowVersion: manifest.workflowVersion,
    status: manifest.status,
    seedHash: manifest.seedHash,
    createdAt: manifest.createdAt,
    updatedAt: manifest.updatedAt,
    outputs: manifest.outputs,
    stageRuns: manifest.stageRuns.map(
      (run): StageRunView => ({
        stageId: run.stageId,
        stageRunId: run.stageRunId,
        status: run.status,
        contractVersion: run.contractVersion,
        ...(run.implementationVersion !== undefined ? { implementationVersion: run.implementationVersion } : {}),
        inputRefs: run.inputRefs,
        ...(run.outputRef ? { outputRef: run.outputRef } : {}),
        ...(run.cacheKey ? { cacheKey: run.cacheKey } : {}),
        ...(run.skippedSourceStageRunId ? { skippedSourceStageRunId: run.skippedSourceStageRunId } : {}),
        ...(run.skipReason ? { skipReason: run.skipReason } : {}),
        attempts: run.attempts,
        repairs: run.repairs,
        ...(run.failure ? { failure: run.failure } : {}),
        startedAt: run.startedAt,
        ...(run.completedAt ? { completedAt: run.completedAt } : {}),
      })
    ),
  };
}

function toMetaView(meta: RunMeta): RunMetaView {
  return {
    runId: meta.runId,
    question: meta.question,
    ...(meta.source ? { source: meta.source } : {}),
    ...(meta.parentRunId ? { parentRunId: meta.parentRunId } : {}),
    ...(meta.status ? { status: meta.status } : {}),
    ...(meta.createdAt ? { createdAt: meta.createdAt } : {}),
    ...(meta.domain ? { domain: meta.domain } : {}),
    ...(meta.label ? { label: meta.label } : {}),
    ...(meta.model ? { model: meta.model } : {}),
    ...(meta.compiledOk !== undefined ? { compiledOk: meta.compiledOk } : {}),
    ...(meta.durationMs !== undefined ? { durationMs: meta.durationMs } : {}),
    ...(meta.routing !== undefined ? { routing: meta.routing } : {}),
    ...(meta.error ? { error: meta.error } : {}),
    ...(meta.enhancement !== undefined ? { enhancement: meta.enhancement } : {}),
    ...(meta.timing ? { timing: meta.timing } : {}),
    ...(meta.stages !== undefined ? { stages: meta.stages } : {}),
    ...(meta.coverage !== undefined ? { coverage: meta.coverage } : {}),
  };
}

/**
 * 调试器的数据源：只读 `ai-runs`（或 fixtures），可选先按当前代码现算。
 *
 * - live：复用模型产物，确定性阶段按当前代码重算；结果是内存里的 overlay store。
 * - disk：直接读运行目录里的产物；只有模型阶段落盘的运行会缺确定性产物。
 * - auto：先 live，失败回退 disk，并把错误带到 UI。
 */
export class DebugSource {
  private readonly cache = new Map<string, { at: number; value: Promise<Session> }>();

  constructor(private readonly baseDir: string = AI_RUNS_DIR) {}

  async list(): Promise<RunSummary[]> {
    return listPlayableRuns(this.baseDir).map((meta) => ({
      runId: meta.runId,
      question: meta.question,
      status: meta.status,
      source: meta.source,
      createdAt: meta.createdAt,
      ...(meta.label ? { label: meta.label } : {}),
      ...(meta.domain ? { domain: meta.domain } : {}),
      ...(meta.model ? { model: meta.model } : {}),
      ...(meta.compiledOk !== undefined ? { compiledOk: meta.compiledOk } : {}),
      ...(meta.durationMs !== undefined ? { durationMs: meta.durationMs } : {}),
      ...(meta.timing?.totalMs !== undefined ? { totalMs: meta.timing.totalMs } : {}),
    }));
  }

  async open(runId: string, options: OpenOptions = {}): Promise<RunDetail> {
    return (await this.session(runId, options)).detail;
  }

  async stage(runId: string, stageId: string, options: OpenOptions = {}): Promise<StageDetail> {
    const { detail, store } = await this.session(runId, options);
    const stageRun = detail.manifest.stageRuns.find((run) => run.stageId === stageId);
    if (!stageRun) throw new Error(`未知阶段：${stageId}`);
    // 阶段 ref 统一从产物图取，保证「读阶段」与「读图」看到同一份索引。
    const graph = buildGraph({ runId, status: detail.manifest.status, stageRuns: detail.manifest.stageRuns });
    const ref = graph.byStage.get(stageId)?.ref;
    let envelope: ArtifactEnvelope<unknown> | undefined;
    let error: string | undefined;
    if (ref) {
      try {
        envelope = await store.read(ref);
      } catch (cause) {
        error = errorOf(cause);
      }
    }
    const inputs: StageInputView[] = [];
    for (const inputRef of envelope?.inputRefs ?? []) {
      try {
        inputs.push({ stageId: inputRef.producerStageId, ref: inputRef, envelope: await store.read(inputRef) });
      } catch (cause) {
        inputs.push({ stageId: inputRef.producerStageId, ref: inputRef, error: errorOf(cause) });
      }
    }
    const diskContentHash = await this.diskHash(runId, stageId);
    return {
      stageId,
      stageRun,
      ...(ref ? { ref } : {}),
      ...(envelope ? { envelope } : {}),
      inputs,
      ...(diskContentHash ? { diskContentHash } : {}),
      ...(error ? { error } : {}),
    };
  }

  /** 磁盘 manifest 里该阶段的 hash；fixture/snapshot 同样可用。 */
  private async diskHash(runId: string, stageId: string): Promise<string | undefined> {
    try {
      const disk = await new FileRunStore(runDir(runId, this.baseDir)).load(runId);
      return disk?.outputs[stageId]?.contentHash;
    } catch {
      return undefined;
    }
  }

  async playable(runId: string, options: OpenOptions = {}): Promise<string | undefined> {
    const { detail, store } = await this.session(runId, options);
    const ref = detail.manifest.outputs["compile"];
    if (!ref) return undefined;
    try {
      const envelope = await store.read(ref);
      if (isRecord(envelope.payload) && typeof envelope.payload.playable === "string") return envelope.payload.playable;
    } catch {
      return undefined;
    }
    return undefined;
  }

  async trace(runId: string, nodeId: string, options: OpenOptions = {}): Promise<TraceResult> {
    const { detail, store } = await this.session(runId, options);
    const graph = buildGraph({ runId, status: detail.manifest.status, stageRuns: detail.manifest.stageRuns });
    return traceNode(graph, (ref) => store.read(ref), nodeId);
  }

  /** 按 ref 读产物（live 会话读内存 overlay store，disk 回退读磁盘）。 */
  async read(runId: string, ref: ArtifactRef, options: OpenOptions = {}): Promise<ArtifactEnvelope<unknown>> {
    const { store } = await this.session(runId, options);
    return store.read(ref);
  }

  async diff(a: string, b: string): Promise<DiffResult> {
    const [left, right] = await Promise.all([this.session(a, {}), this.session(b, {})]);
    return diffManifests(a, left.detail.manifest, b, right.detail.manifest);
  }

  /** 产物被编辑后清掉内存会话，避免继续展示旧的现算结果。 */
  invalidate(runId: string): void {
    for (const key of this.cache.keys()) {
      if (key.endsWith(`\0${runId}`)) this.cache.delete(key);
    }
  }

  private session(runId: string, options: OpenOptions): Promise<Session> {
    if (!isSafeRunId(runId)) throw new Error(`runId 不合法：${runId}`);
    const key = `${this.baseDir}\0${runId}`;
    if (!options.refresh) {
      const hit = this.cache.get(key);
      if (hit && Date.now() - hit.at < 60_000) return hit.value;
    }
    const value = this.loadSession(runId, options);
    this.cache.set(key, { at: Date.now(), value });
    value.catch(() => this.cache.delete(key));
    return value;
  }

  private async loadSession(runId: string, options: OpenOptions): Promise<Session> {
    const dir = runDir(runId, this.baseDir);
    const meta = readJson<RunMeta>(join(dir, "meta.json"));
    const timing = readJson<Timing>(join(dir, "timing.json"));
    const recordings = readJson<Recordings>(join(dir, "recordings.json"));

    let manifest: PipelineRunManifest | undefined;
    let store: ArtifactStore | undefined;
    let mode: RunMode = "disk";
    let error: string | undefined;

    if (options.mode !== "disk") {
      try {
        const live = await recomputeRun(runId, this.baseDir);
        manifest = live.manifest;
        store = live.store;
        mode = "live";
      } catch (cause) {
        error = errorOf(cause);
      }
    }

    if (!manifest) {
      const disk = await new FileRunStore(dir).load(runId);
      if (!disk) throw new Error(`未找到运行 ${runId}${error ? `（现算失败：${error}）` : ""}`);
      manifest = disk;
      store = new FileArtifactStore(dir);
    }
    if (!store) throw new Error(`运行 ${runId} 没有可用的 ArtifactStore`);

    const detail: RunDetail = {
      runId,
      mode,
      ...(error ? { error } : {}),
      ...(meta ? { meta: toMetaView(meta) } : {}),
      manifest: toManifestView(manifest),
      ...(timing ? { timing } : {}),
      ...(recordings ? { recordings } : {}),
    };
    return { detail, store };
  }
}
