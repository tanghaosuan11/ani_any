import type { FixtureVerifyResult, FixtureVerifySummary } from "@aniany/debug-contracts";

/** 一个阶段在整批 fixture 里的影响面。 */
export interface StageImpactAggregate {
  stageId: string;
  /** 该阶段发生变化的 fixture 数。 */
  fixtures: number;
  /** 本次验证的 fixture 总数（分母）。 */
  total: number;
  changed: number;
  added: number;
  removed: number;
  /** 逐 fixture 的细节，按 runId 排序。 */
  details: Array<{ runId: string; question: string; before?: string; after?: string }>;
}

/** 哪些阶段受影响、各影响几个 fixture；按影响面降序、阶段名升序。 */
export function aggregateFixtureStages(summary: FixtureVerifySummary): StageImpactAggregate[] {
  const byStage = new Map<string, StageImpactAggregate>();
  for (const result of summary.results) {
    for (const stage of result.changed) {
      const aggregate = byStage.get(stage.stageId) ?? {
        stageId: stage.stageId,
        fixtures: 0,
        total: summary.total,
        changed: 0,
        added: 0,
        removed: 0,
        details: [],
      };
      aggregate.fixtures += 1;
      aggregate[stage.kind] += 1;
      aggregate.details.push({
        runId: result.runId,
        question: result.question,
        ...(stage.before ? { before: stage.before } : {}),
        ...(stage.after ? { after: stage.after } : {}),
      });
      byStage.set(stage.stageId, aggregate);
    }
  }
  return [...byStage.values()]
    .map((aggregate) => ({ ...aggregate, details: aggregate.details.sort((a, b) => a.runId.localeCompare(b.runId)) }))
    .sort((a, b) => b.fixtures - a.fixtures || a.stageId.localeCompare(b.stageId));
}

export interface FixtureShift {
  /** 上次有变化、这次没有。 */
  fixed: string[];
  /** 上次没有、这次有（含上次整批里没出现的阶段）。 */
  appeared: string[];
  /** 两次都有变化。 */
  persists: string[];
}

/** 把逐条结果汇总成一次验证的摘要（UI 分条跑时每跑完一条也能展示）。 */
export function summarizeFixtureResults(results: readonly FixtureVerifyResult[]): FixtureVerifySummary {
  return {
    results: [...results],
    total: results.length,
    changed: results.filter((result) => result.changed.length > 0).length,
    failed: results.filter((result) => !result.ok).length,
  };
}

/** 两次验证之间阶段级的变化：用来判断这次改动修好了什么、又影响了什么。 */
export function diffFixtureStages(previous: FixtureVerifySummary, current: FixtureVerifySummary): FixtureShift {
  const before = new Map(aggregateFixtureStages(previous).map((item) => [item.stageId, item.fixtures]));
  const after = new Map(aggregateFixtureStages(current).map((item) => [item.stageId, item.fixtures]));
  const shift: FixtureShift = { fixed: [], appeared: [], persists: [] };
  for (const stageId of [...new Set([...before.keys(), ...after.keys()])]) {
    const beforeCount = before.get(stageId) ?? 0;
    const afterCount = after.get(stageId) ?? 0;
    if (beforeCount > 0 && afterCount === 0) shift.fixed.push(stageId);
    else if (beforeCount === 0 && afterCount > 0) shift.appeared.push(stageId);
    else if (beforeCount > 0 && afterCount > 0) shift.persists.push(stageId);
  }
  return { fixed: shift.fixed.sort(), appeared: shift.appeared.sort(), persists: shift.persists.sort() };
}

/** PR / issue / agent 都能直接贴的摘要。 */
export function fixtureSummaryMarkdown(summary: FixtureVerifySummary): string {
  const lines = [`fixture 回归：${summary.total} 条，${summary.changed} 条有变化，${summary.failed} 条失败`];
  for (const aggregate of aggregateFixtureStages(summary)) {
    const kinds = [
      aggregate.changed > 0 ? `${aggregate.changed} hash` : "",
      aggregate.added > 0 ? `${aggregate.added} 新增` : "",
      aggregate.removed > 0 ? `${aggregate.removed} 移除` : "",
    ]
      .filter(Boolean)
      .join(" / ");
    lines.push(`- ${aggregate.stageId}: ${aggregate.fixtures}/${aggregate.total}（${kinds}）`);
  }
  const failed = summary.results.filter((result) => !result.ok);
  if (failed.length > 0) {
    lines.push("");
    for (const result of failed) lines.push(`- 失败 ${result.runId} @ ${result.failedStageId ?? "?"}：${result.error ?? ""}`);
  }
  return lines.join("\n");
}
