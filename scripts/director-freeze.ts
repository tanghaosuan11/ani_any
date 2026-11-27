/** 把候选 run 冻结为 baseline：复制 run 目录 + manifest；must-explain 必须人工预注册。 */
import { join } from "node:path";
import { freezeBaseline, readBaselineCandidates, readMustExplain } from "./lib/director-baseline";
import { replayInputsOf } from "./lib/director-replay";

function arg(name: string): string | undefined {
  const index = process.argv.indexOf(name);
  return index >= 0 ? process.argv[index + 1] : undefined;
}

const baseline = arg("--baseline");
const out = arg("--out");
if (!baseline || !out) {
  console.error("用法：pnpm director:freeze --baseline <baseline.json> --out <dir> [--must-explain <map.json>] [--require-must-explain] [--dry-run]");
  process.exit(1);
}
const mustExplainPath = arg("--must-explain");
const requireMustExplain = process.argv.includes("--require-must-explain");
if (requireMustExplain && !mustExplainPath) {
  console.error("--require-must-explain 需要同时提供 --must-explain <map.json>");
  process.exit(1);
}
const dryRun = process.argv.includes("--dry-run");
const sourceDir = arg("--dir") ?? join(process.cwd(), "ai-runs");
const rows = readBaselineCandidates(baseline);
const mustExplain = mustExplainPath ? readMustExplain(mustExplainPath) : undefined;
const replay: Record<string, NonNullable<ReturnType<typeof replayInputsOf>>> = {};
for (const row of rows) {
  const inputs = replayInputsOf(join(sourceDir, row.runId));
  if (inputs) replay[row.runId] = inputs;
}
const result = freezeBaseline({
  sourceDir,
  outDir: out,
  rows,
  mustExplain,
  replay,
  requireMustExplain,
  dryRun,
});
const unreviewed = result.runs.filter((run) => mustExplain?.[run.runId] === undefined).length;
console.log(dryRun ? `dry-run：${result.runs.length} 条（未写盘）` : `frozen: ${result.runs.length} 条 → ${join(out, "manifest.json")}`);
if (unreviewed > 0) {
  console.log(`must-explain 未评审：${unreviewed}/${result.runs.length} 条；冻结产物可用，但不能据此宣称 must-explain 就绪。`);
}
