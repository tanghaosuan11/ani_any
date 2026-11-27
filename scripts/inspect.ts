/**
 * 阶段级调试器：浏览 / 溯源 / 对比一次 run 的各阶段产物。
 *
 * 用法：
 *   pnpm inspect <runId>                  # 列出各阶段状态
 *   pnpm inspect <runId> --stage direction # 打印某阶段产物
 *   pnpm inspect <runId> --trace s1:n1     # 从布局节点溯源到 source
 */
import type { ArtifactEnvelope } from "@aniany/contracts";
import { FileArtifactStore, FileRunStore, type ArtifactStore } from "@aniany/pipeline";
import { buildGraph, traceNode } from "@aniany/debug-core";
import { recomputeRun } from "./lib/live-run";
import { runDir } from "./lib/run-history";
import { diffManifests } from "./lib/debug/diff";

const runId = process.argv[2];
const flag = process.argv[3];
const arg = process.argv[4];

if (!runId) {
  console.error("用法：pnpm inspect <runId> [--stage <id> | --trace <nodeId>]");
  process.exit(1);
}

const dir = runDir(runId);
// 优先按当前代码现算（模型产物复用、确定性阶段只在内存里）；现算不了（如老运行缺 meta）再读磁盘上的产物。
const live = await recomputeRun(runId).catch(() => undefined);
const store: ArtifactStore = live?.store ?? new FileArtifactStore(dir);
const manifest = live?.manifest ?? (await new FileRunStore(dir).load(runId));
if (!manifest) {
  console.error(`未找到 run：ai-runs/${runId}`);
  process.exit(1);
}

const short = (hash?: string) => (hash ? hash.slice(0, 10) : "-");

if (flag === "--stage") {
  const ref = manifest.outputs[arg!];
  if (!ref) {
    console.error(`阶段 ${arg} 无产物`);
    process.exit(1);
  }
  const env: ArtifactEnvelope<unknown> = await store.read(ref);
  console.log(`# ${env.kind} (schema ${env.schemaVersion})  producer=${env.producer.stageId}@${env.producer.contractVersion}+${env.producer.implementationVersion}`);
  console.log(`# inputRefs: ${env.inputRefs.map((r) => r.producerStageId).join(", ") || "(无)"}`);
  console.log(JSON.stringify(env.payload, null, 2));
} else if (flag === "--trace") {
  if (!arg) {
    console.error("--trace 需要节点 id");
    process.exit(1);
  }
  const graph = buildGraph({ runId, status: manifest.status, stageRuns: manifest.stageRuns });
  const trace = await traceNode(graph, (ref) => store.read(ref), arg);
  if (!trace.found) {
    console.error(`未找到节点 ${arg}`);
    process.exit(1);
  }
  console.log(`◉ 节点 ${trace.nodeId}`);
  for (const step of trace.steps) console.log(`  └─ [${step.stage}] ${step.text}`);
} else if (flag === "--diff") {
  const other = await new FileRunStore(runDir(arg!)).load(arg!);
  if (!other) {
    console.error(`未找到对比 run：ai-runs/${arg}`);
    process.exit(1);
  }
  const diff = diffManifests(manifest.runId, manifest, other.runId, other);
  console.log(`对比 ${diff.a}  vs  ${diff.b}\n`);
  let changed = 0;
  for (const stage of diff.stages) {
    const mark = !stage.before ? "新增" : !stage.after ? "删除" : stage.before === stage.after ? "  = " : "变化";
    if (mark === "变化") changed++;
    console.log(`  ${mark}  ${stage.stageId.padEnd(15)} ${short(stage.before)}  →  ${short(stage.after)}`);
  }
  console.log(`\n${changed} 个阶段内容变化`);
} else {
  console.log(`run ${manifest.runId}  workflow=${manifest.workflowId}@${manifest.workflowVersion}  status=${manifest.status}\n`);
  for (const r of manifest.stageRuns) {
    const line = [r.stageId.padEnd(15), r.status.padEnd(10), `attempts=${r.attempts}`, `repairs=${r.repairs}`, `hash=${short(r.outputRef?.contentHash)}`];
    if (r.failure) line.push(`FAIL:${r.failure.code}`);
    console.log(line.join("  "));
  }
}
