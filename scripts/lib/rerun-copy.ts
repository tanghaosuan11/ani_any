import { cpSync, existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";

/** 非原地 rerun：复制可复用的模型产物、清单和阶段历史；stage-runs 的 runId 改写到新目录。 */
export function copyRerunInputs(sourceDir: string, targetDir: string, targetRunId: string): void {
  mkdirSync(targetDir, { recursive: true });
  for (const name of ["artifacts", "runs"]) {
    const from = join(sourceDir, name);
    if (existsSync(from)) cpSync(from, join(targetDir, name), { recursive: true });
  }

  const fromStage = join(sourceDir, "stage-runs");
  if (!existsSync(fromStage)) return;
  const toStage = join(targetDir, "stage-runs", targetRunId);
  mkdirSync(toStage, { recursive: true });
  const copy = (dir: string): void => {
    for (const entry of readdirSync(dir, { withFileTypes: true })) {
      const path = join(dir, entry.name);
      if (entry.isDirectory()) {
        copy(path);
        continue;
      }
      if (!entry.name.endsWith(".json")) continue;
      const record = JSON.parse(readFileSync(path, "utf-8")) as { runId?: unknown } & Record<string, unknown>;
      writeFileSync(join(toStage, entry.name), JSON.stringify({ ...record, runId: targetRunId }, null, 2), "utf-8");
    }
  };
  copy(fromStage);
}
