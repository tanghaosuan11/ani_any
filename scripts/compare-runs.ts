/**
 * 冻结运行的新旧对比（安全网）：按当前代码现算 tests/fixtures/runs/ 下每条运行，导出可比对的结果；
 * 两份导出逐条比较，回答「这次改动对真实课程改了什么」。
 *
 * 用法：
 *   pnpm compare-runs dump <file> [--runs <dir>]   # 改动前 / 后各导出一份
 *   pnpm compare-runs diff <before> <after>        # 逐条运行对比
 *
 * 只比对确定性阶段的结果（模型阶段复用冻结的产物）；不切换 git 版本，基线请在改动前的代码上 dump。
 */
import { readdirSync, readFileSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import type { CompiledArtifact, Diagnostic, KernelNode } from "@aniany/contracts";
import { recomputeRun } from "./lib/live-run";

interface TimelineEntry {
  kind: string;
  nodeId?: string;
  [key: string]: unknown;
}

interface RunDump {
  stages: Array<{ stageId: string; status: string }>;
  duration?: number;
  timeline: TimelineEntry[];
  /** 叶子：路径（宿主节点 / 叶子 id）→ 序列化内容。 */
  scene: Array<[string, string]>;
  ui: Array<[string, string]>;
  /** 界面交互描述（触发点、目标、冻结时刻、变淡、命中区域……）。 */
  interactions: unknown[];
  issues: Array<Pick<Diagnostic, "code" | "severity" | "targetRef">>;
}

type Dump = Record<string, RunDump>;

/** 场景树拍平成叶子列表：路径由沿途带 id 的节点组成（没有 id 的用序号），便于定位变化所在的节点。 */
function leaves(node: KernelNode | undefined, path = "", out: Array<[string, string]> = []): Array<[string, string]> {
  if (!node) return out;
  const n = node as KernelNode & { id?: string; children?: KernelNode[]; child?: KernelNode };
  if (n.kind === "leaf") {
    out.push([`${path}/${n.id ?? ""}`, JSON.stringify(n)]);
    return out;
  }
  (n.children ?? []).forEach((child, i) => leaves(child, `${path}/${n.id ?? i}`, out));
  if (n.child) leaves(n.child, `${path}/${n.id ?? "t"}`, out);
  return out;
}

async function dump(file: string, runsDir: string): Promise<void> {
  const result: Dump = {};
  for (const runId of readdirSync(runsDir, { withFileTypes: true }).filter((d) => d.isDirectory()).map((d) => d.name).sort()) {
    const { manifest, store } = await recomputeRun(runId, runsDir);
    const ref = manifest.outputs["compile"];
    const compiled = ref ? ((await store.read(ref)).payload as CompiledArtifact) : undefined;
    const playable = compiled
      ? (JSON.parse(compiled.playable) as {
          duration?: number;
          timeline?: TimelineEntry[];
          scene?: { root?: KernelNode };
          ui?: { root?: KernelNode };
          interactions?: unknown[];
        })
      : undefined;
    result[runId] = {
      stages: manifest.stageRuns.map((s) => ({ stageId: s.stageId, status: s.status })),
      ...(playable?.duration !== undefined ? { duration: playable.duration } : {}),
      timeline: playable?.timeline ?? [],
      scene: leaves(playable?.scene?.root),
      ui: leaves(playable?.ui?.root),
      interactions: playable?.interactions ?? [],
      issues: (compiled?.issues ?? []).map((i) => ({ code: i.code, severity: i.severity, ...(i.targetRef ? { targetRef: i.targetRef } : {}) })),
    };
    console.log(`  ${runId}：时间轴 ${result[runId]!.timeline.length} 条，场景叶子 ${result[runId]!.scene.length} 个`);
  }
  writeFileSync(file, JSON.stringify(result), "utf-8");
  console.log(`已导出 ${Object.keys(result).length} 条运行 → ${file}`);
}

const isPart = (entry: TimelineEntry) => (entry.nodeId ?? "").includes("#");
const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);

/** 叶子差异所在的宿主节点（路径前几段），最多列出几个。 */
function changedHosts(before: Array<[string, string]>, after: Array<[string, string]>): { count: number; hosts: string[] } {
  const a = new Map(before);
  const b = new Map(after);
  const changed = [...new Set([...a.keys(), ...b.keys()])].filter((key) => a.get(key) !== b.get(key));
  const hosts = [...new Set(changed.map((key) => key.split("/").filter(Boolean).slice(0, 4).join("/")))];
  return { count: changed.length, hosts };
}

function diff(beforeFile: string, afterFile: string): void {
  const before = JSON.parse(readFileSync(beforeFile, "utf-8")) as Dump;
  const after = JSON.parse(readFileSync(afterFile, "utf-8")) as Dump;
  let changedRuns = 0;
  for (const runId of [...new Set([...Object.keys(before), ...Object.keys(after)])].sort()) {
    const a = before[runId];
    const b = after[runId];
    if (!a || !b) {
      console.log(`${runId}：${a ? "改动后缺失" : "改动前缺失"}`);
      changedRuns++;
      continue;
    }
    const lines: string[] = [];
    if (!same(a.stages, b.stages)) {
      const before = new Map(a.stages.map((st) => [st.stageId, st.status]));
      const after = new Map(b.stages.map((st) => [st.stageId, st.status]));
      const added = [...after.keys()].filter((id) => !before.has(id));
      const removed = [...before.keys()].filter((id) => !after.has(id));
      const changed = [...after.keys()].filter((id) => before.has(id) && before.get(id) !== after.get(id)).map((id) => `${id} ${before.get(id)}→${after.get(id)}`);
      lines.push(
        `阶段：${[added.length ? `新增 ${added.join(", ")}` : "", removed.length ? `移除 ${removed.join(", ")}` : "", changed.length ? `状态变化 ${changed.join(", ")}` : ""].filter(Boolean).join("；") || "顺序变化"}`
      );
    }
    if (a.duration !== b.duration) lines.push(`时长：${a.duration} → ${b.duration}`);
    if (!same(a.timeline, b.timeline)) {
      const plainSame = same(a.timeline.filter((e) => !isPart(e)), b.timeline.filter((e) => !isPart(e)));
      lines.push(
        `时间轴：${a.timeline.length} → ${b.timeline.length} 条；` +
          (plainSame ? "只有部件条目（节点#部件）不同" : "非部件条目也不同")
      );
    }
    for (const [label, x, y] of [["场景树", a.scene, b.scene], ["界面层", a.ui, b.ui]] as const) {
      if (same(x, y)) continue;
      const { count, hosts } = changedHosts(x, y);
      lines.push(`${label}：${count} 个叶子变化，位于 ${hosts.slice(0, 5).join("，")}${hosts.length > 5 ? " 等" : ""}`);
    }
    // 旧导出没有 interactions 字段：按空列表比。
    const ia = a.interactions ?? [];
    const ib = b.interactions ?? [];
    if (!same(ia, ib)) {
      const ids = (list: unknown[]) => new Map(list.map((i) => [(i as { id?: string }).id ?? "?", JSON.stringify(i)]));
      const x = ids(ia);
      const y = ids(ib);
      const changed = [...new Set([...x.keys(), ...y.keys()])].filter((id) => x.get(id) !== y.get(id));
      lines.push(`界面交互：${ia.length} → ${ib.length} 个；变化 ${changed.join(", ")}`);
    }
    if (!same(a.issues, b.issues)) lines.push(`编译诊断：${a.issues.length} → ${b.issues.length}（${JSON.stringify(b.issues.map((i) => i.code))}）`);
    if (lines.length === 0) {
      console.log(`${runId}：无变化`);
    } else {
      changedRuns++;
      console.log(`${runId}：`);
      for (const line of lines) console.log(`  - ${line}`);
    }
  }
  console.log(changedRuns === 0 ? "全部运行无变化。" : `${changedRuns} 条运行有变化。`);
}

async function main(): Promise<void> {
  const [command, ...rest] = process.argv.slice(2);
  const runsIdx = rest.indexOf("--runs");
  const runsDir = resolve(runsIdx >= 0 ? rest[runsIdx + 1]! : join(process.cwd(), "tests", "fixtures", "runs"));
  const files = rest.filter((arg, i) => !arg.startsWith("--") && (runsIdx < 0 || i !== runsIdx + 1));
  if (command === "dump" && files[0]) return dump(files[0], runsDir);
  if (command === "diff" && files[0] && files[1]) return diff(files[0], files[1]);
  console.error("用法：pnpm compare-runs dump <file> [--runs <dir>]  |  pnpm compare-runs diff <before> <after>");
  process.exit(1);
}

main().catch((err) => {
  console.error(err instanceof Error ? err.message : err);
  process.exit(1);
});
