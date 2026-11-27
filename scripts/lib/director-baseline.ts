import { cpSync, existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join, resolve, sep } from "node:path";
import { isSafeRunId } from "./run-history";
import type { ReplayInputs } from "./director-replay";

/** 把候选 run 复制成可重放 baseline：只复制 run 目录与 manifest，不修改源 run。 */
export interface BaselineRow {
  runId: string;
  question?: string;
  versions?: Record<string, string | undefined>;
  artifacts?: Record<string, boolean>;
  mustExplain?: string[];
}

export interface FreezeBaselineOptions {
  sourceDir: string;
  outDir: string;
  rows: readonly BaselineRow[];
  /** runId → must-explain claim ids；缺省为空。 */
  mustExplain?: Record<string, readonly string[]>;
  /** runId → Direction 输入（Capability + Policy）；缺省不写。 */
  replay?: Record<string, ReplayInputs>;
  /** 要求每条 run 都有 must-explain 条目（空数组也算已评审）。 */
  requireMustExplain?: boolean;
  dryRun?: boolean;
}

export interface FrozenBaseline {
  schemaVersion: "director-baseline/1" | "director-baseline/2";
  createdAt: string;
  sourceDir: string;
  runs: Array<{
    runId: string;
    question: string;
    versions: Record<string, string | undefined>;
    artifacts: Record<string, boolean>;
    mustExplain: string[];
    replay?: ReplayInputs;
  }>;
}

function safeRows(rows: readonly BaselineRow[]): BaselineRow[] {
  const seen = new Set<string>();
  const result: BaselineRow[] = [];
  for (const row of rows) {
    if (!isSafeRunId(row.runId)) throw new Error(`非法 runId：${row.runId}`);
    if (seen.has(row.runId)) continue;
    seen.add(row.runId);
    result.push(row);
  }
  return result;
}

function assertTargetsOutsideSource(sourceDir: string, outDir: string, rows: readonly BaselineRow[]): void {
  const out = resolve(outDir);
  if (out === resolve(sourceDir)) throw new Error("out 不能等于源目录，否则会覆盖源 run");
  for (const row of rows) {
    const source = resolve(sourceDir, row.runId);
    if (out === source || out.startsWith(`${source}${sep}`)) {
      throw new Error(`out 不能在源 run 内部：${row.runId}`);
    }
  }
}

export function freezeBaseline(options: FreezeBaselineOptions): FrozenBaseline {
  const rows = safeRows(options.rows);
  if (rows.length === 0) throw new Error("没有可冻结的 baseline 行");
  if (options.requireMustExplain) {
    const missing = rows
      .filter((row) => options.mustExplain?.[row.runId] === undefined && row.mustExplain === undefined)
      .map((row) => row.runId);
    if (missing.length > 0) throw new Error(`must-explain 未评审：${missing.join(", ")}`);
  }
  const mustExplainOf = (row: BaselineRow) => [...(options.mustExplain?.[row.runId] ?? row.mustExplain ?? [])];
  assertTargetsOutsideSource(options.sourceDir, options.outDir, rows);
  if (options.dryRun) {
    return {
      schemaVersion: "director-baseline/2",
      createdAt: new Date().toISOString(),
      sourceDir: options.sourceDir,
      runs: rows.map((row) => ({
        runId: row.runId,
        question: row.question ?? "",
        versions: row.versions ?? {},
        artifacts: row.artifacts ?? {},
        mustExplain: mustExplainOf(row),
        ...(options.replay?.[row.runId] ? { replay: options.replay[row.runId] } : {}),
      })),
    };
  }
  mkdirSync(options.outDir, { recursive: true });
  const runs: FrozenBaseline["runs"] = [];
  for (const row of rows) {
    const source = join(options.sourceDir, row.runId);
    if (!existsSync(join(source, "runs", `${row.runId}.json`))) {
      throw new Error(`run 缺少清单：${row.runId}`);
    }
    const target = join(options.outDir, row.runId);
    rmSync(target, { recursive: true, force: true });
    cpSync(source, target, { recursive: true });
    const mustExplain = mustExplainOf(row);
    runs.push({
      runId: row.runId,
      question: row.question ?? "",
      versions: row.versions ?? {},
      artifacts: row.artifacts ?? {},
      mustExplain,
      ...(options.replay?.[row.runId] ? { replay: options.replay[row.runId] } : {}),
    });
  }
  const baseline: FrozenBaseline = {
    schemaVersion: "director-baseline/2",
    createdAt: new Date().toISOString(),
    sourceDir: options.sourceDir,
    runs,
  };
  writeFileSync(join(options.outDir, "manifest.json"), `${JSON.stringify(baseline, null, 2)}\n`, "utf-8");
  return baseline;
}

export function readBaselineCandidates(path: string): BaselineRow[] {
  const value = JSON.parse(readFileSync(path, "utf-8")) as { selected?: BaselineRow[]; rows?: BaselineRow[] };
  const rows = value.selected ?? value.rows;
  if (!Array.isArray(rows)) throw new Error(`${path} 缺少 selected/rows`);
  return rows;
}

/** must-explain 映射格式：{ "<runId>": ["claim-id", ...] }。 */
export function readMustExplain(path: string): Record<string, string[]> {
  const value = JSON.parse(readFileSync(path, "utf-8")) as Record<string, unknown>;
  const result: Record<string, string[]> = {};
  for (const [runId, ids] of Object.entries(value)) {
    if (!isSafeRunId(runId)) throw new Error(`must-explain 含非法 runId：${runId}`);
    if (!Array.isArray(ids) || ids.some((id) => typeof id !== "string")) {
      throw new Error(`must-explain.${runId} 必须是 string[]`);
    }
    result[runId] = ids as string[];
  }
  return result;
}
