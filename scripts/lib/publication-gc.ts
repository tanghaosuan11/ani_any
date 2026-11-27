import { FileBuildSnapshotStore, type BuildSnapshotStore } from "@aniany/pipeline";
import { filePublicationStores, latestPublicationRecords, type PublicationStores } from "./publication";
import { runDir } from "./run-history";

export interface PruneResult {
  kept: string[];
  removed: string[];
}

export interface PublicationGcStores extends PublicationStores {
  buildSnapshots: BuildSnapshotStore;
}

/**
 * 保留当前版本和最近 keep 个版本；删除其余 Playable、编译产物和发布历史。
 * 同一编译产物仍被保留版本引用时不会删除。
 */
export async function prunePublications(
  runId: string,
  baseDir: string,
  keep = 3,
  stores?: PublicationGcStores
): Promise<PruneResult> {
  const dir = runDir(runId, baseDir);
  const base = stores ?? { ...filePublicationStores(dir), buildSnapshots: new FileBuildSnapshotStore(dir) };
  const publications = base.publications;
  const playables = base.playables;
  const artifacts = base.artifacts;
  const snapshots = base.buildSnapshots;

  const current = await publications.current(runId);
  const ordered = latestPublicationRecords(await publications.history(runId), current);
  const keepIds = new Set<string>();
  if (current) keepIds.add(current.playableId);
  for (const record of ordered) {
    if (keepIds.size >= Math.max(1, Math.floor(keep))) break;
    keepIds.add(record.playableId);
  }

  const keptRecords = await Promise.all([...keepIds].map((id) => playables.get(id)));
  const usedArtifacts = new Set(keptRecords.flatMap((record) => (record ? [record.artifactRef.contentHash] : [])));
  const usedBuilds = new Set(keptRecords.flatMap((record) => (record ? [record.buildId] : [])));
  const removed: string[] = [];
  for (const record of ordered) {
    if (keepIds.has(record.playableId)) continue;
    const playable = await playables.get(record.playableId);
    if (playable) {
      if (!usedArtifacts.has(playable.artifactRef.contentHash)) await artifacts.remove?.(playable.artifactRef);
      if (!usedBuilds.has(playable.buildId)) await snapshots.remove?.(playable.buildId);
      await playables.remove?.(playable.playableId);
    }
    await publications.remove?.(runId, record.playableId);
    removed.push(record.playableId);
  }
  return { kept: [...keepIds], removed };
}
