/**
 * render-qa CLI：对 playable JSON 做非空白渲染检查。
 *
 * 用法：
 *   pnpm render-qa <playable.json> [width] [height]
 */
import { readFileSync } from "node:fs";
import type { CompiledArtifact } from "@aniany/contracts";
import { renderQa } from "@aniany/horizontal";
import { createPlaywrightQaRunner } from "./lib/render-qa-runner";

const file = process.argv[2];
if (!file) {
  console.error("用法: pnpm render-qa <playable.json> [width] [height]");
  process.exit(1);
}

const width = Number(process.argv[3] ?? 800);
const height = Number(process.argv[4] ?? 600);
const playable = readFileSync(file, "utf-8");

const artifact: CompiledArtifact = {
  schemaVersion: "compiled-artifact/3",
  artifactId: "render-qa-cli",
  documentRevision: "cli",
  buildFingerprint: "",
  artifactHash: "",
  playable,
  ok: true,
  issues: [],
};

const runner = createPlaywrightQaRunner();
const report = await renderQa(artifact, [{ width, height }], runner);
await runner.dispose();

console.log(JSON.stringify(report, null, 2));
process.exit(report.status === "fail" ? 1 : 0);
