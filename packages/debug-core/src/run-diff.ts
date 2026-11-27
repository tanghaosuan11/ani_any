/** 阶段的最小快照：只留 hash 与状态，用来比较「编辑前后 / 重跑前后」。 */
export interface StageSnapshot {
  stageId: string;
  status: string;
  contentHash?: string;
}

export interface StageSnapshotDiff {
  /** 两边都有、hash 不同。 */
  changed: string[];
  /** 只在后一份里出现。 */
  added: string[];
  /** 只在前一份里出现。 */
  removed: string[];
  /** hash 相同或缺失，但状态变了（如 failed → succeeded）。 */
  statusChanged: Array<{ stageId: string; from: string; to: string }>;
}

export function stageSnapshots(
  stages: readonly { stageId: string; status: string; outputRef?: { contentHash: string } }[]
): StageSnapshot[] {
  return stages.map((stage) => ({
    stageId: stage.stageId,
    status: stage.status,
    ...(stage.outputRef?.contentHash ? { contentHash: stage.outputRef.contentHash } : {}),
  }));
}

export function diffStageSnapshots(before: readonly StageSnapshot[], after: readonly StageSnapshot[]): StageSnapshotDiff {
  const beforeById = new Map(before.map((stage) => [stage.stageId, stage]));
  const afterById = new Map(after.map((stage) => [stage.stageId, stage]));
  const diff: StageSnapshotDiff = { changed: [], added: [], removed: [], statusChanged: [] };

  for (const stage of after) {
    const previous = beforeById.get(stage.stageId);
    if (!previous) {
      diff.added.push(stage.stageId);
      continue;
    }
    if (previous.contentHash !== stage.contentHash) diff.changed.push(stage.stageId);
    else if (previous.status !== stage.status) {
      diff.statusChanged.push({ stageId: stage.stageId, from: previous.status, to: stage.status });
    }
  }
  for (const stage of before) {
    if (!afterById.has(stage.stageId)) diff.removed.push(stage.stageId);
  }
  return diff;
}
