import { mkdir, readFile, access, rename, readdir, open, unlink } from "node:fs/promises";
import { randomUUID } from "node:crypto";
import { dirname, join } from "node:path";
import type { ArtifactEnvelope, ArtifactRef } from "@aniany/contracts";
import { contentHash } from "./hash";
import type { ArtifactStore, BuildInputSnapshot, BuildSnapshotStore, CacheEntry, CacheStore, PipelineRunManifest, PlayableRecord, PlayableStore, PublicationRecord, PublicationStore, RunStore, StageRunRecord } from "./types";

/**
 * 内存 ArtifactStore：内容寻址，storageKey = kind/contentHash。
 *
 * 满足「Artifact 只追加不覆盖」：不同内容对应不同 key，相同内容幂等返回同一 ref。
 */
export class InMemoryArtifactStore implements ArtifactStore {
  private byKey = new Map<string, ArtifactEnvelope<unknown>>();

  async put(envelope: ArtifactEnvelope<unknown>): Promise<ArtifactRef> {
    const hash = contentHash(envelope.payload);
    const storageKey = `${envelope.kind}/${hash}`;
    const ref: ArtifactRef = {
      kind: envelope.kind,
      schemaVersion: envelope.schemaVersion,
      contentHash: hash,
      storageKey,
      producerStageId: envelope.producer.stageId,
    };
    if (!this.byKey.has(storageKey)) {
      this.byKey.set(storageKey, envelope);
    }
    return ref;
  }

  async read(ref: ArtifactRef): Promise<ArtifactEnvelope<unknown>> {
    const envelope = this.byKey.get(ref.storageKey);
    if (!envelope) {
      throw new Error(`ARTIFACT_NOT_FOUND: ${ref.storageKey}`);
    }
    return envelope;
  }

  async remove(ref: ArtifactRef): Promise<void> {
    this.byKey.delete(ref.storageKey);
  }
}

export class InMemoryCacheStore implements CacheStore {
  private map = new Map<string, CacheEntry>();

  async get(key: string): Promise<CacheEntry | undefined> {
    return this.map.get(key);
  }

  async set(key: string, entry: CacheEntry): Promise<void> {
    this.map.set(key, entry);
  }
}

export class InMemoryRunStore implements RunStore {
  private map = new Map<string, PipelineRunManifest>();

  async save(manifest: PipelineRunManifest): Promise<void> {
    this.map.set(manifest.runId, manifest);
  }

  async load(runId: string): Promise<PipelineRunManifest | undefined> {
    return this.map.get(runId);
  }
}

export class InMemoryBuildSnapshotStore implements BuildSnapshotStore {
  private map = new Map<string, BuildInputSnapshot>();

  async save(snapshot: BuildInputSnapshot): Promise<void> {
    this.map.set(snapshot.buildId, snapshot);
  }

  async get(buildId: string): Promise<BuildInputSnapshot | undefined> {
    return this.map.get(buildId);
  }

  async remove(buildId: string): Promise<void> {
    this.map.delete(buildId);
  }
}

export class InMemoryPlayableStore implements PlayableStore {
  private map = new Map<string, PlayableRecord>();

  async save(record: PlayableRecord): Promise<void> {
    this.map.set(record.playableId, record);
  }

  async get(playableId: string): Promise<PlayableRecord | undefined> {
    return this.map.get(playableId);
  }

  async remove(playableId: string): Promise<void> {
    this.map.delete(playableId);
  }
}

export class InMemoryPublicationStore implements PublicationStore {
  private currentByRun = new Map<string, PublicationRecord>();
  private historyByRun = new Map<string, PublicationRecord[]>();

  async publish(record: PublicationRecord): Promise<void> {
    this.currentByRun.set(record.runId, record);
    const history = this.historyByRun.get(record.runId) ?? [];
    history.push(record);
    this.historyByRun.set(record.runId, history);
  }

  async current(runId: string): Promise<PublicationRecord | undefined> {
    return this.currentByRun.get(runId);
  }

  async history(runId: string): Promise<PublicationRecord[]> {
    return [...(this.historyByRun.get(runId) ?? [])];
  }

  async remove(runId: string, playableId: string): Promise<void> {
    if (this.currentByRun.get(runId)?.playableId === playableId) return;
    const history = (this.historyByRun.get(runId) ?? []).filter((record) => record.playableId !== playableId);
    this.historyByRun.set(runId, history);
  }
}

/* ---- 文件实现（跨进程持久化 + 阶段级调试） ---- */

async function exists(p: string): Promise<boolean> {
  try {
    await access(p);
    return true;
  } catch {
    return false;
  }
}

async function removeIfExists(p: string): Promise<void> {
  try {
    await unlink(p);
  } catch (err) {
    if ((err as { code?: unknown }).code !== "ENOENT") throw err;
  }
}

async function writeFileAtomic(path: string, data: string): Promise<void> {
  const dir = dirname(path);
  await mkdir(dir, { recursive: true });
  const tmp = `${path}.${process.pid}.${randomUUID()}.tmp`;
  try {
    const handle = await open(tmp, "w");
    try {
      await handle.writeFile(data, "utf-8");
      await handle.sync();
    } finally {
      await handle.close();
    }
    await rename(tmp, path);
  } catch (err) {
    await removeIfExists(tmp).catch(() => undefined);
    throw err;
  }
  try {
    const handleDir = await open(dir, "r");
    try {
      await handleDir.sync();
    } finally {
      await handleDir.close();
    }
  } catch {
    // 某些文件系统不支持目录 fsync；rename 已经保证路径完整。
  }
}

/**
 * 文件 ArtifactStore：内容寻址，写 `<dir>/artifacts/<contentHash>.json`。
 * 与内存版同样的 append-only 语义（已存在则不覆盖）。
 */
export class FileArtifactStore implements ArtifactStore {
  constructor(private readonly dir: string) {}

  private path(hash: string): string {
    return join(this.dir, "artifacts", `${hash}.json`);
  }

  async put(envelope: ArtifactEnvelope<unknown>): Promise<ArtifactRef> {
    const hash = contentHash(envelope.payload);
    const ref: ArtifactRef = {
      kind: envelope.kind,
      schemaVersion: envelope.schemaVersion,
      contentHash: hash,
      storageKey: `${envelope.kind}/${hash}`,
      producerStageId: envelope.producer.stageId,
    };
    const p = this.path(hash);
    if (!(await exists(p))) {
      await writeFileAtomic(p, JSON.stringify(envelope, null, 2));
    }
    return ref;
  }

  async read(ref: ArtifactRef): Promise<ArtifactEnvelope<unknown>> {
    const raw = await readFile(this.path(ref.contentHash), "utf-8");
    return JSON.parse(raw) as ArtifactEnvelope<unknown>;
  }

  async remove(ref: ArtifactRef): Promise<void> {
    await removeIfExists(this.path(ref.contentHash));
  }
}

/** 文件 RunStore：写 `<dir>/runs/<runId>.json`，每次阶段执行另写 `<dir>/stage-runs/<runId>/<stageRunId>.json`。 */
export class FileRunStore implements RunStore {
  constructor(private readonly dir: string) {}

  private path(runId: string): string {
    return join(this.dir, "runs", `${runId}.json`);
  }

  private stageRunPath(runId: string, stageRunId: string): string {
    return join(this.dir, "stage-runs", runId, `${stageRunId}.json`);
  }

  async save(manifest: PipelineRunManifest): Promise<void> {
    // 先写 stage sidecars，再写 manifest 投影；stage 记录不可变，已存在就不重复写。
    for (const stageRun of manifest.stageRuns) {
      const p = this.stageRunPath(manifest.runId, stageRun.stageRunId);
      if (!(await exists(p))) {
        await writeFileAtomic(p, JSON.stringify({ runId: manifest.runId, ...stageRun }, null, 2));
      }
    }
    await writeFileAtomic(this.path(manifest.runId), JSON.stringify(manifest, null, 2));
  }

  async load(runId: string): Promise<PipelineRunManifest | undefined> {
    const p = this.path(runId);
    if (!(await exists(p))) return undefined;
    const manifest = JSON.parse(await readFile(p, "utf-8")) as PipelineRunManifest;
    const byId = new Map(manifest.stageRuns.map((run) => [run.stageRunId, run]));
    for (const run of await this.listStageRuns(runId)) byId.set(run.stageRunId, run);
    const stageRuns = [...byId.values()];
    const outputs = { ...manifest.outputs };
    for (const run of stageRuns) {
      if (run.status === "succeeded" && run.outputRef) outputs[run.stageId] = run.outputRef;
    }
    return { ...manifest, stageRuns, outputs };
  }

  async listStageRuns(runId: string): Promise<StageRunRecord[]> {
    const records = new Map<string, StageRunRecord>();
    const readFileRecord = async (path: string): Promise<void> => {
      try {
        const raw = JSON.parse(await readFile(path, "utf-8")) as { runId?: string } & StageRunRecord;
        if (raw.runId !== runId) return;
        const { runId: _runId, ...record } = raw;
        records.set(record.stageRunId, record);
      } catch {
        // 损坏的阶段记录不影响历史读取。
      }
    };
    const own = join(this.dir, "stage-runs", runId);
    if (await exists(own)) {
      for (const file of await readdir(own)) {
        if (file.endsWith(".json")) await readFileRecord(join(own, file));
      }
    }
    const legacy = join(this.dir, "stage-runs");
    if (await exists(legacy)) {
      for (const entry of await readdir(legacy, { withFileTypes: true })) {
        if (!entry.isFile() || !entry.name.endsWith(".json")) continue;
        await readFileRecord(join(legacy, entry.name));
      }
    }
    return [...records.values()].sort((a, b) => a.startedAt.localeCompare(b.startedAt) || a.stageRunId.localeCompare(b.stageRunId));
  }
}

/** 文件 Build 快照：写 `<dir>/builds/<buildId>.json`。 */
export class FileBuildSnapshotStore implements BuildSnapshotStore {
  constructor(private readonly dir: string) {}

  private path(buildId: string): string {
    return join(this.dir, "builds", `${buildId}.json`);
  }

  async save(snapshot: BuildInputSnapshot): Promise<void> {
    await writeFileAtomic(this.path(snapshot.buildId), JSON.stringify(snapshot, null, 2));
  }

  async get(buildId: string): Promise<BuildInputSnapshot | undefined> {
    const p = this.path(buildId);
    if (!(await exists(p))) return undefined;
    return JSON.parse(await readFile(p, "utf-8")) as BuildInputSnapshot;
  }

  async remove(buildId: string): Promise<void> {
    await removeIfExists(this.path(buildId));
  }
}

/** 文件 Playable 记录：写 `<dir>/playables/<playableId>.json`。 */
export class FilePlayableStore implements PlayableStore {
  constructor(private readonly dir: string) {}

  private path(playableId: string): string {
    return join(this.dir, "playables", `${playableId}.json`);
  }

  async save(record: PlayableRecord): Promise<void> {
    await writeFileAtomic(this.path(record.playableId), JSON.stringify(record, null, 2));
  }

  async get(playableId: string): Promise<PlayableRecord | undefined> {
    const p = this.path(playableId);
    if (!(await exists(p))) return undefined;
    return JSON.parse(await readFile(p, "utf-8")) as PlayableRecord;
  }

  async remove(playableId: string): Promise<void> {
    await removeIfExists(this.path(playableId));
  }
}

/** 文件发布记录：`<dir>/publications/<runId>/current.json` + `history/<time>-<playableId>.json`。 */
export class FilePublicationStore implements PublicationStore {
  constructor(private readonly dir: string) {}

  private runDir(runId: string): string {
    return join(this.dir, "publications", runId);
  }

  private currentPath(runId: string): string {
    return join(this.runDir(runId), "current.json");
  }

  private historyPath(record: PublicationRecord): string {
    const stamp = record.publishedAt.replaceAll(":", "-").replaceAll(".", "-");
    return join(this.runDir(record.runId), "history", `${stamp}-${record.playableId}.json`);
  }

  async publish(record: PublicationRecord): Promise<void> {
    await writeFileAtomic(this.historyPath(record), JSON.stringify(record, null, 2));
    await writeFileAtomic(this.currentPath(record.runId), JSON.stringify(record, null, 2));
  }

  async current(runId: string): Promise<PublicationRecord | undefined> {
    const p = this.currentPath(runId);
    if (!(await exists(p))) return undefined;
    return JSON.parse(await readFile(p, "utf-8")) as PublicationRecord;
  }

  async history(runId: string): Promise<PublicationRecord[]> {
    const dir = join(this.runDir(runId), "history");
    if (!(await exists(dir))) return [];
    const records: PublicationRecord[] = [];
    for (const file of await readdir(dir)) {
      if (!file.endsWith(".json")) continue;
      try {
        records.push(JSON.parse(await readFile(join(dir, file), "utf-8")) as PublicationRecord);
      } catch {
        // 损坏的发布记录跳过。
      }
    }
    return records.sort((a, b) => a.publishedAt.localeCompare(b.publishedAt) || a.playableId.localeCompare(b.playableId));
  }

  async remove(runId: string, playableId: string): Promise<void> {
    if ((await this.current(runId))?.playableId === playableId) return;
    const dir = join(this.runDir(runId), "history");
    if (!(await exists(dir))) return;
    for (const file of await readdir(dir)) {
      if (!file.endsWith(".json")) continue;
      try {
        const record = JSON.parse(await readFile(join(dir, file), "utf-8")) as PublicationRecord;
        if (record.playableId === playableId) await removeIfExists(join(dir, file));
      } catch {
        // 损坏文件不处理。
      }
    }
  }
}

/* ---- 叠加实现（读旧产物、写只进内存） ---- */

/**
 * 叠加 ArtifactStore：读先查内存、再查底层；写只进内存。
 * 用于「按当前代码现算」：复用磁盘上的旧产物，但新算出的产物不落盘。
 */
export class OverlayArtifactStore implements ArtifactStore {
  private readonly overlay = new InMemoryArtifactStore();
  constructor(private readonly base: ArtifactStore) {}

  async put(envelope: ArtifactEnvelope<unknown>): Promise<ArtifactRef> {
    return this.overlay.put(envelope);
  }

  async read(ref: ArtifactRef): Promise<ArtifactEnvelope<unknown>> {
    try {
      return await this.overlay.read(ref);
    } catch {
      return this.base.read(ref);
    }
  }
}

/** 叠加 RunStore：读先查内存、再查底层；写只进内存。 */
export class OverlayRunStore implements RunStore {
  private readonly overlay = new InMemoryRunStore();
  constructor(private readonly base: RunStore) {}

  async save(manifest: PipelineRunManifest): Promise<void> {
    await this.overlay.save(manifest);
  }

  async load(runId: string): Promise<PipelineRunManifest | undefined> {
    return (await this.overlay.load(runId)) ?? this.base.load(runId);
  }
}

/**
 * 分流 ArtifactStore：产出阶段在 durable 集合里的写入底层（落盘），其余只进内存；读两边都查。
 * 用于「只保存模型阶段产物」：确定性阶段随时可按当前代码现算，不必落盘。
 */
export class PartitionedArtifactStore implements ArtifactStore {
  private readonly memory = new InMemoryArtifactStore();
  constructor(
    private readonly durable: ArtifactStore,
    private readonly durableStageIds: ReadonlySet<string>
  ) {}

  async put(envelope: ArtifactEnvelope<unknown>): Promise<ArtifactRef> {
    return this.durableStageIds.has(envelope.producer.stageId) ? this.durable.put(envelope) : this.memory.put(envelope);
  }

  async read(ref: ArtifactRef): Promise<ArtifactEnvelope<unknown>> {
    try {
      return await this.memory.read(ref);
    } catch {
      return this.durable.read(ref);
    }
  }
}
