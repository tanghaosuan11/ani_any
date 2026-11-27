/**
 * 命令行：按当前代码现算某次历史运行，把 playable 打到标准输出（不调用模型、不落盘）。
 *
 * 用法：pnpm live <runId> [--summary]
 *   --summary  只打印编译是否通过、诊断与时长，不输出整个 playable
 */
import { computeRunPlayable } from "./lib/live-run";

async function main(): Promise<void> {
  const args = process.argv.slice(2);
  const runId = args.find((a) => !a.startsWith("--"));
  if (!runId) {
    console.error("用法：pnpm live <runId> [--summary]");
    process.exit(1);
  }
  const live = await computeRunPlayable(runId);
  if (args.includes("--summary")) {
    const duration = (JSON.parse(live.playable) as { duration?: number }).duration ?? 0;
    console.log(JSON.stringify({ ok: live.ok, duration, issues: live.issues.map((i) => `${i.severity} ${i.code} ${i.message}`) }, null, 2));
    return;
  }
  process.stdout.write(live.playable);
}

main().catch((err) => {
  console.error(err instanceof Error ? err.message : err);
  process.exit(1);
});
