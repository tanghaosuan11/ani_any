/**
 * 把一次真实运行的 composition 文档导出成组件编辑器可导入的 JSON。
 *
 * 用法：pnpm export-document <runId> [--out <path>]
 * 缺省写到系统临时目录，并打印路径。
 */
import { existsSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { SceneRepresentation } from "@aniany/contracts";
import { recomputeRun } from "./lib/live-run";
import { AI_RUNS_DIR, isSafeRunId } from "./lib/run-history";

const args = process.argv.slice(2);
const runId = args.find((arg) => !arg.startsWith("--"));
const outIndex = args.indexOf("--out");
const out = (outIndex >= 0 ? args[outIndex + 1] : undefined) ?? join(tmpdir(), `aniany-${runId ?? "run"}.document.json`);

if (!runId || !isSafeRunId(runId)) {
  console.error("用法：pnpm export-document <runId> [--out <path>]");
  process.exit(1);
}

const fixtures = join(process.cwd(), "tests", "fixtures", "runs");
const baseDir = existsSync(join(fixtures, runId)) ? fixtures : AI_RUNS_DIR;
const { manifest, store } = await recomputeRun(runId, baseDir);
const ref = manifest.outputs["composition"];
if (!ref) {
  console.error(`运行 ${runId} 没有 composition 产物`);
  process.exit(1);
}
const representation = (await store.read(ref)).payload as SceneRepresentation;
writeFileSync(out, `${JSON.stringify(representation.document, null, 2)}\n`, "utf8");

const scenes = representation.document.scenes.length;
const nodes = representation.document.scenes.reduce((sum, scene) => sum + scene.nodes.length, 0);
console.log(`${out}\n${scenes} 幕 / ${nodes} 个节点`);
