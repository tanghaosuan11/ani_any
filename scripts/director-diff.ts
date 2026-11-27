/**
 * Baseline Diff：比较两份 `director:audit --snapshots --out` 产物，输出语义变化。
 *
 * 用法：pnpm director:diff before.json after.json [--json]
 */
import { readFileSync } from "node:fs";
import { diffBaselineRows, type BaselineRow } from "@aniany/debug-core";

function readRows(path: string): BaselineRow[] {
  const value = JSON.parse(readFileSync(path, "utf-8")) as { rows?: BaselineRow[] };
  if (!Array.isArray(value.rows)) throw new Error(`${path} 不是 baseline JSON（缺少 rows）`);
  return value.rows;
}

function main(): void {
  const args = process.argv.slice(2);
  const json = args.includes("--json");
  const paths = args.filter((arg) => !arg.startsWith("--"));
  if (paths.length !== 2) {
    console.error("用法：pnpm director:diff <before.json> <after.json> [--json]");
    process.exit(1);
  }
  const diffs = diffBaselineRows(readRows(paths[0]!), readRows(paths[1]!));
  if (json) {
    console.log(JSON.stringify({ before: paths[0], after: paths[1], diffs }, null, 2));
    return;
  }
  console.log(`before: ${paths[0]}`);
  console.log(`after:  ${paths[1]}`);
  console.log(`变化的 run: ${diffs.length}`);
  if (diffs.length === 0) return;
  for (const diff of diffs) {
    console.log(`${diff.runId} | ${diff.changes.length} 处`);
    for (const change of diff.changes.slice(0, 8)) {
      console.log(`  ${change.kind.padEnd(7)} ${change.path}${change.before ? ` | ${change.before}` : ""}${change.after ? ` -> ${change.after}` : ""}`);
    }
    if (diff.changes.length > 8) console.log(`  …还有 ${diff.changes.length - 8} 处`);
  }
}

main();
