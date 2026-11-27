/**
 * 把一次真实运行冻结成回归用例。
 *
 * 用法：pnpm freeze-run <runId> [...更多 runId]
 * 只复制运行清单、精简的标识，以及模型阶段的产物（重现它们要花时间和 token）；确定性阶段在回归测试里按当前代码现算。
 * 输出：tests/fixtures/runs/<runId>/
 */
import { freezeRun } from "./lib/debug/freeze";

const ids = process.argv.slice(2);
if (ids.length === 0) {
  console.error("用法：pnpm freeze-run <runId> [...更多 runId]");
  process.exit(1);
}
for (const id of ids) {
  const result = freezeRun(id);
  console.log(`${result.runId} → ${result.target}（模型阶段产物：${result.copied.join(", ") || "无"}）`);
}
