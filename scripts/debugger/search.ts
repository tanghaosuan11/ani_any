import type { DebugSource } from "../lib/debug/source";

export interface SearchHit {
  runId: string;
  stageId: string;
  path: string;
  preview: string;
  question?: string;
}

const SEARCH_LIMIT = 80;
const SEARCH_PER_STAGE = 8;

function previewOf(text: string, index: number, length: number): string {
  const start = Math.max(0, index - 40);
  const end = Math.min(text.length, index + length + 40);
  return `${start > 0 ? "…" : ""}${text.slice(start, end)}${end < text.length ? "…" : ""}`.replace(/\s+/g, " ");
}

function searchValue(value: unknown, query: string, path: string, runId: string, stageId: string, hits: SearchHit[], perStage: { count: number }): void {
  if (hits.length >= SEARCH_LIMIT || perStage.count >= SEARCH_PER_STAGE) return;
  if (typeof value === "string") {
    const index = value.toLowerCase().indexOf(query);
    if (index >= 0) {
      hits.push({ runId, stageId, path: path || "(payload)", preview: previewOf(value, index, query.length) });
      perStage.count++;
    }
    return;
  }
  if (typeof value === "number") {
    if (String(value) === query) {
      hits.push({ runId, stageId, path: path || "(payload)", preview: String(value) });
      perStage.count++;
    }
    return;
  }
  if (Array.isArray(value)) {
    for (let i = 0; i < value.length; i++) searchValue(value[i], query, `${path}[${i}]`, runId, stageId, hits, perStage);
    return;
  }
  if (value && typeof value === "object") {
    for (const [key, child] of Object.entries(value)) {
      // playable 是整段字符串，命中也没有定位价值，跳过。
      if (key === "playable" && typeof child === "string") continue;
      searchValue(child, query, path ? `${path}.${key}` : key, runId, stageId, hits, perStage);
    }
  }
}

export async function searchRun(
  source: DebugSource,
  runId: string,
  query: string
): Promise<{ hits: SearchHit[]; scanned: number; query: string }> {
  if (query.length < 2) return { hits: [], scanned: 0, query };
  const detail = await source.open(runId);
  const hits: SearchHit[] = [];
  let scanned = 0;
  for (const stageRun of detail.manifest.stageRuns) {
    if (hits.length >= SEARCH_LIMIT) break;
    try {
      const stage = await source.stage(runId, stageRun.stageId);
      if (stage.envelope?.payload === undefined) continue;
      searchValue(stage.envelope.payload, query, "", runId, stageRun.stageId, hits, { count: 0 });
      scanned++;
    } catch {
      // 阶段读不出来就跳过，不让一次搜索整体失败。
    }
  }
  return { hits, scanned, query };
}

export async function searchAllRuns(
  source: DebugSource,
  query: string,
  deep: boolean
): Promise<{ hits: SearchHit[]; scanned: number; deep: boolean; query: string }> {
  if (query.length < 2) return { hits: [], scanned: 0, deep, query };
  const runs = await source.list();
  const hits: SearchHit[] = [];
  for (const run of runs) {
    const text = `${run.runId} ${run.question} ${run.label ?? ""} ${run.domain ?? ""} ${run.model ?? ""}`.toLowerCase();
    const index = text.indexOf(query);
    if (index >= 0) {
      hits.push({ runId: run.runId, stageId: "", path: "运行信息", preview: previewOf(text, index, query.length), question: run.question });
    }
  }
  let scanned = runs.length;
  if (deep) {
    // 深度扫描只覆盖 compile：节点 id、诊断、旁白文本都在这一层，代价也最可控。
    const targets = runs.slice(0, 40);
    scanned = targets.length;
    for (const run of targets) {
      if (hits.length >= SEARCH_LIMIT) break;
      try {
        const stage = await source.stage(run.runId, "compile");
        if (stage.envelope?.payload === undefined) continue;
        const before = hits.length;
        searchValue(stage.envelope.payload, query, "", run.runId, "compile", hits, { count: 0 });
        for (let i = before; i < hits.length; i++) hits[i]!.question = run.question;
      } catch {
        // 单条 run 读不出来就跳过。
      }
    }
  }
  return { hits, scanned, deep, query };
}
