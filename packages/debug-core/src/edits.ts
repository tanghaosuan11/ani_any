import type { RunEditEntry } from "@aniany/debug-contracts";
import { diffStageSnapshots, type StageSnapshot } from "./run-diff";

/** 一次编辑的持久化记录（可选字段为后加的 hash 快照，旧记录没有）。 */
export interface EditRecordLike {
  stageId: string;
  at: string;
  before: string;
  after: string;
  stagesBefore?: readonly StageSnapshot[];
  stagesAfter?: readonly StageSnapshot[];
}

/** 把编辑记录转成审计条目：算出这次编辑让哪些阶段 hash 变了。 */
export function runEditEntries(records: readonly EditRecordLike[]): RunEditEntry[] {
  return records.map((record) => {
    const changedStages = record.stagesBefore && record.stagesAfter ? changedOf(record.stagesBefore, record.stagesAfter) : [];
    return { stageId: record.stageId, at: record.at, before: record.before, after: record.after, changedStages };
  });
}

function changedOf(before: readonly StageSnapshot[], after: readonly StageSnapshot[]): string[] {
  const diff = diffStageSnapshots(before, after);
  return [...diff.changed, ...diff.added, ...diff.removed];
}
