import type { CompiledArtifact } from "@aniany/contracts";
import { FileArtifactStore, FilePlayableStore, FilePublicationStore, publishPlayable, type ArtifactStore, type PlayableStore, type PublicationRecord, type PublicationStore } from "@aniany/pipeline";
import { runDir } from "./run-history";

export interface PublishedPlayable {
  runId: string;
  playable: string;
  playableId: string;
  buildId: string;
  publishedAt: string;
  ok: boolean;
}

export interface PublicationStores {
  artifacts: ArtifactStore;
  playables: PlayableStore;
  publications: PublicationStore;
}

export function filePublicationStores(dir: string): PublicationStores {
  return {
    artifacts: new FileArtifactStore(dir),
    playables: new FilePlayableStore(dir),
    publications: new FilePublicationStore(dir),
  };
}

export function publicationStoresForRun(runId: string, baseDir: string): PublicationStores {
  return filePublicationStores(runDir(runId, baseDir));
}

export interface PublicationVersion {
  playableId: string;
  buildId: string;
  publishedAt: string;
  contentHash?: string;
  schemaVersion?: string;
  current: boolean;
}

async function playableFromRecord(
  runId: string,
  playableId: string,
  publishedAt: string,
  stores: PublicationStores
): Promise<PublishedPlayable | undefined> {
  const record = await stores.playables.get(playableId);
  if (!record || record.runId !== runId) return undefined;
  const envelope = await stores.artifacts.read(record.artifactRef);
  const compiled = envelope.payload as CompiledArtifact;
  return {
    runId,
    playable: compiled.playable,
    playableId: record.playableId,
    buildId: record.buildId,
    publishedAt,
    ok: compiled.ok,
  };
}

/** 读取某次运行当前发布的 Playable；没有发布记录时返回 undefined。 */
export async function readPublishedPlayable(runId: string, baseDir: string, stores?: PublicationStores): Promise<PublishedPlayable | undefined> {
  const selected = stores ?? publicationStoresForRun(runId, baseDir);
  const current = await selected.publications.current(runId);
  if (!current) return undefined;
  try {
    return await playableFromRecord(runId, current.playableId, current.publishedAt, selected);
  } catch {
    return undefined;
  }
}

/** 读取指定版本的 Playable；用于回滚或固定参考。 */
export async function readPlayable(runId: string, playableId: string, baseDir: string, stores?: PublicationStores): Promise<PublishedPlayable | undefined> {
  const selected = stores ?? publicationStoresForRun(runId, baseDir);
  try {
    return await playableFromRecord(runId, playableId, "", selected);
  } catch {
    return undefined;
  }
}

/** 同一 playableId 只保留最近一次发布；当前指针优先，按发布时间倒序。 */
export function latestPublicationRecords(history: readonly PublicationRecord[], current?: PublicationRecord): PublicationRecord[] {
  const byPlayable = new Map<string, PublicationRecord>();
  for (const record of history) {
    const previous = byPlayable.get(record.playableId);
    if (!previous || previous.publishedAt < record.publishedAt) byPlayable.set(record.playableId, record);
  }
  if (current) byPlayable.set(current.playableId, current);
  return [...byPlayable.values()].sort((a, b) => b.publishedAt.localeCompare(a.publishedAt) || b.playableId.localeCompare(a.playableId));
}

/** 列出一个 run 的发布历史；同一 playableId 只保留最近一次发布。 */
export async function listPublicationVersions(runId: string, baseDir: string, stores?: PublicationStores): Promise<PublicationVersion[]> {
  const selected = stores ?? publicationStoresForRun(runId, baseDir);
  const current = await selected.publications.current(runId);
  const versions: PublicationVersion[] = [];
  for (const record of latestPublicationRecords(await selected.publications.history(runId), current)) {
    const playable = await selected.playables.get(record.playableId);
    versions.push({
      playableId: record.playableId,
      buildId: record.buildId,
      publishedAt: record.publishedAt,
      ...(playable ? { contentHash: playable.contentHash, schemaVersion: playable.schemaVersion } : {}),
      current: current?.playableId === record.playableId,
    });
  }
  return versions;
}

/** 回滚到已有版本：只切换发布指针，不重新 Build。 */
export interface RollbackOptions {
  publishedAt?: string;
  stores?: PublicationStores;
}

export async function rollbackPlayable(
  runId: string,
  playableId: string,
  baseDir: string,
  options: RollbackOptions = {}
): Promise<void> {
  const selected = options.stores ?? publicationStoresForRun(runId, baseDir);
  const record = await selected.playables.get(playableId);
  if (!record || record.runId !== runId) throw new Error(`Playable ${playableId} 不属于运行 ${runId}`);
  await publishPlayable(selected.playables, selected.publications, playableId, options.publishedAt ?? new Date().toISOString());
}
