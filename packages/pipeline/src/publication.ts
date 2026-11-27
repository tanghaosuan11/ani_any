import type { PlayableStore, PublicationRecord, PublicationStore } from "./types";

/** 发布一个已存在的 Playable；只切换当前指针，不删除旧版本。 */
export async function publishPlayable(
  playables: PlayableStore,
  publications: PublicationStore,
  playableId: string,
  publishedAt = new Date().toISOString()
): Promise<PublicationRecord> {
  const playable = await playables.get(playableId);
  if (!playable) throw new Error(`Playable ${playableId} 不存在`);
  const record: PublicationRecord = {
    runId: playable.runId,
    playableId: playable.playableId,
    buildId: playable.buildId,
    publishedAt,
  };
  await publications.publish(record);
  return record;
}
