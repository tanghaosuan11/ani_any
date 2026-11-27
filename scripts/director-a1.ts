/** A1 实验 CLI：生成 explanation-units sidecar。 */
import { runA1 } from "./lib/a1-run";

function arg(name: string): string | undefined {
  const index = process.argv.indexOf(name);
  return index >= 0 ? process.argv[index + 1] : undefined;
}

const ratioArg = arg("--max-length-ratio");
const maxLengthRatio = ratioArg ? Number(ratioArg) : undefined;
if (ratioArg && (!Number.isFinite(maxLengthRatio) || maxLengthRatio! <= 0)) {
  console.error("--max-length-ratio 必须是正数");
  process.exit(1);
}

const report = await runA1({
  baseline: arg("--baseline") ?? "ai-runs/director-baseline",
  out: arg("--out") ?? "ai-runs/a1",
  live: process.argv.includes("--live"),
  ...(arg("--runs") ? { runs: arg("--runs")!.split(",").filter(Boolean) } : {}),
  ...(maxLengthRatio !== undefined ? { maxLengthRatio } : {}),
  ...(process.argv.includes("--strict-draft") ? { strictDraft: true } : {}),
});
if (report.provider) console.log(`model: ${report.provider}`);
for (const row of report.rows) {
  if (row.status === "skipped") console.log(`${row.runId} | 跳过：${row.reason}`);
  else if (row.status === "failed") console.log(`${row.runId} | 模型失败：${row.reason}`);
  else if (row.status === "dry-run")
    console.log(
      `${row.runId} | ${row.promptVersion}${row.maxTotalChars !== undefined ? ` | budget ${row.maxTotalChars}` : ""} | dry-run`
    );
  else
    console.log(
      `${row.runId} | units ${row.units} | projectable ${row.projectable} | errors ${row.errors}` +
        (row.projectable ? "" : " | 跳过投影")
    );
}
if (report.rows.some((row) => row.status === "success" || row.status === "failed"))
  console.log(`done: ${report.succeeded} 成功，${report.skipped} 跳过，${report.failed} 失败`);
if (report.failed > 0) process.exitCode = 1;
