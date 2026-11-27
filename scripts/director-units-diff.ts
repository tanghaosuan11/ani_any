/** 只读比较 ContentModel 在有无 explanationUnits 时的差异。 */
import { existsSync, readdirSync } from "node:fs";
import { join } from "node:path";
import type { SourceBundle } from "@aniany/contracts";
import { contentStats, defineContentModelStage } from "@aniany/authoring";
import { diffSnapshots, snapshotContentModel, type Change } from "@aniany/debug-core";
import { readFrozenRun, readPayload } from "./lib/frozen-run";

function arg(name: string): string | undefined {
  const index = process.argv.indexOf(name);
  return index >= 0 ? process.argv[index + 1] : undefined;
}

function runIdsWithUnits(dir: string): string[] {
  if (!existsSync(dir)) return [];
  return readdirSync(dir, { withFileTypes: true })
    .filter((entry) => entry.isDirectory())
    .map((entry) => entry.name)
    .filter((runId) => existsSync(join(dir, runId, "runs", `${runId}.json`)))
    .filter((runId) => {
      try {
        const run = readFrozenRun(dir, runId);
        return (run.knowledge?.explanationUnits?.length ?? 0) > 0;
      } catch {
        return false;
      }
    })
    .sort();
}

const dir = arg("--dir") ?? "ai-runs";
const only = arg("--runs")?.split(",").filter(Boolean);
const json = process.argv.includes("--json");
const check = process.argv.includes("--check");
const runIds = only ?? runIdsWithUnits(dir);
const stage = defineContentModelStage();
const rows: Array<Record<string, unknown>> = [];
let coverageLosses = 0;

for (const runId of runIds) {
  const run = readFrozenRun(dir, runId);
  const source = readPayload<SourceBundle>(run.runDir, run.manifest.outputs?.source);
  if (!run.knowledge || !source) {
    rows.push({ runId, error: "缺少 Knowledge 或 Source" });
    continue;
  }
  const units = run.knowledge.explanationUnits;
  if (!units || units.length === 0) {
    rows.push({ runId, error: "没有 explanationUnits" });
    continue;
  }
  const { explanationUnits: _units, ...withoutUnits } = run.knowledge;
  const [withResult, withoutResult] = await Promise.all([
    stage.execute(undefined as never, { knowledge: run.knowledge, source }),
    stage.execute(undefined as never, { knowledge: withoutUnits, source }),
  ]);
  if (withResult.status !== "succeeded" || withoutResult.status !== "succeeded") {
    rows.push({ runId, error: "ContentModel 执行失败" });
    continue;
  }
  const changes: Change[] = [];
  diffSnapshots(snapshotContentModel(withoutResult.output), snapshotContentModel(withResult.output), "content", changes);
  const before = contentStats(withoutResult.output);
  const after = contentStats(withResult.output);
  const coverageLoss =
    after.referencedClaims < before.referencedClaims || after.referencedRelations < before.referencedRelations;
  if (coverageLoss) coverageLosses++;
  const row = {
    runId,
    question: run.meta?.question ?? "",
    coverageLoss,
    units: units.length,
    steps: { before: before.steps, after: after.steps },
    claimRefs: { before: before.referencedClaims, after: after.referencedClaims },
    relationRefs: { before: before.referencedRelations, after: after.referencedRelations },
    changes: changes.length,
    changeSummary: changes.slice(0, 12).map((change) => ({
      kind: change.kind,
      path: change.path,
      ...(change.before !== undefined ? { before: change.before } : {}),
      ...(change.after !== undefined ? { after: change.after } : {}),
    })),
  };
  rows.push(row);
  if (!json) {
    console.log(
      `${runId.slice(0, 12)} | units ${row.units} | steps ${before.steps}→${after.steps} | ` +
        `claims ${before.referencedClaims}→${after.referencedClaims} | rels ${before.referencedRelations}→${after.referencedRelations} | ` +
        `changes ${changes.length}${coverageLoss ? " | COVERAGE LOSS" : ""}`
    );
    for (const change of row.changeSummary.slice(0, 4)) console.log(`  ${change.kind} ${change.path}`);
  }
}

if (check) {
  if (coverageLosses > 0) {
    console.error(`units 覆盖回退：${coverageLosses} 条`);
    process.exitCode = 1;
  } else {
    console.log(`check: ${runIds.length} 条 units run，覆盖无回退`);
  }
}
if (json) console.log(JSON.stringify({ dir, rows, coverageLosses }, null, 2));
