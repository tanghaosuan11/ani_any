import { api } from "@/api";
import type {
  ArtifactDiffResult,
  ArtifactGraphView,
  CommandDescriptor,
  CommandResult,
  EditHistoryEntry,
  FixtureVerifyResult,
  FixtureVerifySummary,
  RunEditEntry,
} from "@aniany/debug-contracts";
import type { RunDiagnosis } from "@aniany/debug-core";
import type {
  DiffResult,
  EditPayloadResponse,
  RunDetail,
  RunSummary,
  StageDetail,
  StageImpact,
  TraceResult,
  VisualDiffResult,
} from "@/types";

export type SourceKind = "run" | "fixture";

function withSource(path: string, source?: SourceKind): string {
  if (source !== "fixture") return path;
  return `${path}${path.includes("?") ? "&" : "?"}source=fixture`;
}

/**
 * 数据层：所有 HTTP 端点在这里集中，组件不拼 URL。
 * 旧端点（run/stage/diff/search）保持现状；graph/commands 是产物图与命令表入口。
 * `source` 缺省为 ai-runs，传 "fixture" 时读冻结 fixture。
 */
export const data = {
  listRuns(source?: SourceKind): Promise<RunSummary[]> {
    return api<RunSummary[]>(withSource("/api/runs", source));
  },

  openRun(runId: string, refresh = false, source?: SourceKind): Promise<RunDetail> {
    return api<RunDetail>(withSource(`/api/runs/${encodeURIComponent(runId)}${refresh ? "?refresh=1" : ""}`, source));
  },

  openStage(runId: string, stageId: string, refresh = false, source?: SourceKind): Promise<StageDetail> {
    return api<StageDetail>(
      withSource(`/api/runs/${encodeURIComponent(runId)}/stages/${encodeURIComponent(stageId)}${refresh ? "?refresh=1" : ""}`, source)
    );
  },

  /** 运行级诊断：失败/跳过/重试/compile 诊断/编辑/最慢阶段。fixture 来源同样可用。 */
  runDiagnosis(runId: string, source?: SourceKind): Promise<RunDiagnosis> {
    return api<RunDiagnosis>(withSource(`/api/runs/${encodeURIComponent(runId)}/diagnosis`, source));
  },

  /** 整个 run 的编辑记录（fixture 恒为空）。 */
  runEdits(runId: string, source?: SourceKind): Promise<RunEditEntry[]> {
    return api<RunEditEntry[]>(withSource(`/api/runs/${encodeURIComponent(runId)}/edits`, source));
  },

  graph(runId: string, source?: SourceKind): Promise<ArtifactGraphView> {
    return api<ArtifactGraphView>(withSource(`/api/graph?run=${encodeURIComponent(runId)}`, source));
  },

  commands(): Promise<CommandDescriptor[]> {
    return api<CommandDescriptor[]>("/api/commands");
  },

  runCommand<T = unknown>(id: string, args: Record<string, unknown>): Promise<CommandResult & { value?: T }> {
    return api<CommandResult & { value?: T }>(`/api/commands/${encodeURIComponent(id)}`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ args }),
    });
  },

  trace(runId: string, nodeId: string, refresh = false, source?: SourceKind): Promise<TraceResult> {
    return api<TraceResult>(
      withSource(`/api/runs/${encodeURIComponent(runId)}/trace?nodeId=${encodeURIComponent(nodeId)}${refresh ? "&refresh=1" : ""}`, source)
    );
  },

  diff(a: string, b: string): Promise<DiffResult> {
    return api<DiffResult>(`/api/diff?a=${encodeURIComponent(a)}&b=${encodeURIComponent(b)}`);
  },

  visualDiff(params: { a: string; b: string; at?: string }): Promise<VisualDiffResult> {
    const query = new URLSearchParams({ a: params.a, b: params.b });
    if (params.at) query.set("t", params.at);
    return api<VisualDiffResult>(`/api/visual-diff?${query.toString()}`);
  },

  searchRun<T = { hits: unknown[]; scanned: number; query: string }>(runId: string, query: string, source?: SourceKind): Promise<T> {
    return api<T>(withSource(`/api/runs/${encodeURIComponent(runId)}/search?q=${encodeURIComponent(query)}`, source));
  },

  searchAll<T = { hits: unknown[]; scanned: number; query: string }>(query: string, deep: boolean, source?: SourceKind): Promise<T> {
    return api<T>(withSource(`/api/search?q=${encodeURIComponent(query)}${deep ? "&deep=1" : ""}`, source));
  },

  rerun(runId: string, from?: string): Promise<{ runId: string }> {
    return api<{ runId: string }>("/api/rerun", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ runId, ...(from ? { from } : {}) }),
    });
  },

  offline(question: string): Promise<{ runId: string }> {
    return api<{ runId: string }>("/api/offline", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ question }),
    });
  },

  freeze(runId: string): Promise<{ target: string; copied: string[] }> {
    return api<{ target: string; copied: string[] }>("/api/freeze", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ runId }),
    });
  },

  recall(runId: string, stageId: string): Promise<{ runId: string; status: string }> {
    return api<{ runId: string; status: string }>(
      `/api/runs/${encodeURIComponent(runId)}/stages/${encodeURIComponent(stageId)}/recall`,
      { method: "POST" }
    );
  },

  impact(runId: string, stageId: string): Promise<StageImpact> {
    return api<StageImpact>(`/api/runs/${encodeURIComponent(runId)}/stages/${encodeURIComponent(stageId)}/impact`);
  },

  editPayload(runId: string, stageId: string, payload: unknown, force = false): Promise<EditPayloadResponse> {
    return api<EditPayloadResponse>(`/api/runs/${encodeURIComponent(runId)}/stages/${encodeURIComponent(stageId)}/payload`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ payload, ...(force ? { force: true } : {}) }),
    });
  },

  revertPayload(runId: string, stageId: string): Promise<EditPayloadResponse> {
    return api<EditPayloadResponse>(`/api/runs/${encodeURIComponent(runId)}/stages/${encodeURIComponent(stageId)}/revert`, {
      method: "POST",
    });
  },

  frameUrl(runId: string, at: number): string {
    return `/api/runs/${encodeURIComponent(runId)}/frame?t=${Math.round(at)}`;
  },

  async verifyFixtures(): Promise<FixtureVerifySummary> {
    const result = await data.runCommand<FixtureVerifySummary>("fixtures.verify", {});
    if (!result.ok) throw new Error(result.error);
    if (!result.value) throw new Error("没有返回验证结果");
    return result.value;
  },

  async verifyFixture(runId: string): Promise<FixtureVerifyResult> {
    const result = await data.runCommand<FixtureVerifyResult>("fixtures.verifyOne", { runId });
    if (!result.ok) throw new Error(result.error);
    if (!result.value) throw new Error("没有返回验证结果");
    return result.value;
  },

  /** 只需要 contentHash：pin 的完整 ref 与编辑历史里的 hash 都能直接传。 */
  async artifactDiff(params: { aRunId: string; aRef: { contentHash: string }; bRunId: string; bRef: { contentHash: string } }): Promise<ArtifactDiffResult> {
    const result = await data.runCommand<ArtifactDiffResult>("artifact.diff", params);
    if (!result.ok) throw new Error(result.error);
    if (!result.value) throw new Error("没有返回对比结果");
    return result.value;
  },

  async stageHistory(runId: string, stageId: string): Promise<EditHistoryEntry[]> {
    const result = await data.runCommand<EditHistoryEntry[]>("stage.history", { runId, stageId });
    if (!result.ok) throw new Error(result.error);
    return result.value ?? [];
  },

  async revertTo(runId: string, stageId: string, index: number): Promise<EditPayloadResponse> {
    const result = await data.runCommand<EditPayloadResponse>("stage.revertTo", { runId, stageId, index });
    if (!result.ok) return { ok: false, error: result.error };
    if (!result.value) return { ok: false, error: "没有返回回滚结果" };
    return result.value;
  },
};
