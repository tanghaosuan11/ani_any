import { AI_RUNS_DIR } from "./lib/run-history";
import { cleanupTempFiles, pruneRuns } from "./lib/run-gc";

const args = process.argv.slice(2);
const keepArg = args.indexOf("--keep");
const keepFromArgs = keepArg >= 0 ? Number(args[keepArg + 1]) : undefined;
const keepFromEnv = Number(process.env.ANIANY_KEEP_RUNS);
const keep = Number.isFinite(keepFromArgs) ? keepFromArgs! : Number.isFinite(keepFromEnv) && keepFromEnv > 0 ? keepFromEnv : 20;
if (!Number.isFinite(keep) || keep <= 0) {
  console.error("--keep 需要正整数");
  process.exit(1);
}

const dryRun = !args.includes("--delete");
const result = pruneRuns(AI_RUNS_DIR, { keep, dryRun });
const tempFiles = dryRun ? 0 : cleanupTempFiles(AI_RUNS_DIR);
if (args.includes("--json")) {
  console.log(JSON.stringify({ ...result, tempFiles }, null, 2));
} else {
  console.log(`保留 ${result.kept.length} 个 run，${dryRun ? "将删除" : "已删除"} ${result.removed.length} 个`);
  for (const run of result.removed) console.log(`  - ${run.runId}  ${run.createdAt}${run.status ? `  ${run.status}` : ""}`);
  if (tempFiles > 0) console.log(`清理 ${tempFiles} 个临时文件`);
  if (dryRun && result.removed.length > 0) console.log("加 --delete 实际删除");
}
