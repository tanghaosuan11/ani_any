/**
 * 用已有运行的模型产物重跑确定性阶段（rerunFrom），不调用任何模型。
 *
 * 用法：
 *   pnpm rerun <runId>                    # 默认从 direction 往下重跑（direction → composition → compile）
 *   pnpm rerun <runId> --from composition # 只重跑 composition → compile
 *   pnpm rerun <runId> --in-place         # 原地重算：不新建运行目录，覆盖该运行的清单与 playable
 *
 * 默认原运行保持不变：把原运行的产物与清单复制到新的 ai-runs/<newRunId>/，在新目录里恢复并重跑，
 * 新运行作为一条历史记录出现在播放器「AI 历史」中。
 * --in-place 用于反复验证同一道题：模型产物照样复用，只是不再每次多出一个运行目录。
 */
import { rerunRun } from "./lib/rerun-run";
import { AI_RUNS_DIR } from "./lib/run-history";

async function main(): Promise<void> {
  const args = process.argv.slice(2);
  const fromIdx = args.indexOf("--from");
  const from = fromIdx >= 0 ? args[fromIdx + 1] : "direction";
  const inPlace = args.includes("--in-place");
  const sourceRunId = args.find((a, i) => !a.startsWith("--") && (fromIdx < 0 || i !== fromIdx + 1));
  if (!sourceRunId || !from) {
    console.error("用法：pnpm rerun <runId> [--from direction|composition|compile] [--in-place]");
    process.exit(1);
  }

  const { runId, result } = await rerunRun(sourceRunId, { from, inPlace });
  for (const s of result.manifest.stageRuns) {
    console.log(`  ${s.stageId.padEnd(14)} ${s.status}${s.skipReason ? `（${s.skipReason}）` : ""}`);
  }
  const where = `${AI_RUNS_DIR.endsWith("ai-runs") ? "ai-runs" : AI_RUNS_DIR}/${runId}`;
  console.log(inPlace ? `原地重算完成：${result.manifest.status}  ${where}` : `重跑完成：${result.manifest.status}  ${sourceRunId} → ${where}`);
}

main().catch((err) => {
  console.error(err instanceof Error ? err.message : err);
  process.exit(1);
});
