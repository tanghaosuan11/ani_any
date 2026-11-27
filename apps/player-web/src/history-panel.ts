import type { AnswerDocument } from "@aniany/contracts";
import { timingDetail, timingSummary, type GenerationTiming } from "./timing";

/** 服务器 ai-runs/ 里的一次历史运行（/api/runs）。 */
export interface HistoryRun {
  runId: string;
  kind?: "lesson" | "answer" | "mixed";
  question: string;
  source?: string;
  status?: string;
  createdAt?: string;
  model?: string;
  label?: string;
  domain?: string;
  explanationUnits?: boolean;
  durationMs?: number;
  error?: string;
  timing?: GenerationTiming;
  publish?: { commit: "published" | "meta-only" | "pointer-failed"; error?: string };
  buildError?: string;
}

export interface PlayableAudio {
  status: "pending" | "ready" | "failed" | "none";
  url?: string;
  durationMs?: number;
  error?: string;
}

export interface PlayableVersion {
  playableId?: string;
  buildId?: string;
  publishedAt?: string;
  audio?: PlayableAudio;
}

export interface HistoryPanelElements {
  toggle: HTMLButtonElement;
  panel: HTMLElement;
  list: HTMLOListElement;
  status: HTMLElement;
  refresh: HTMLButtonElement;
  close: HTMLButtonElement;
}

function whenLabel(iso?: string): string {
  if (!iso) return "";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "";
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

/**
 * 「AI 历史」面板：读取 ai-runs 里已生成的运行（/api/runs），按 kind 取 playable 或 answer。
 * 面板只负责列表与取数，播放 / 展示交给回调。
 */
export function mountHistoryPanel(
  el: HistoryPanelElements,
  onPlayable: (run: HistoryRun, playable: string, version: PlayableVersion) => void,
  onAnswer: (run: HistoryRun, answer: AnswerDocument) => void
): void {
  const setOpen = (open: boolean) => {
    el.panel.hidden = !open;
    if (open) void fetchHistory();
  };

  async function fetchHistory(): Promise<void> {
    el.status.textContent = "读取中…";
    try {
      const res = await fetch("/api/runs");
      const body = (await res.json()) as { ok?: boolean; runs?: HistoryRun[]; error?: string };
      if (!res.ok || !body.ok || !Array.isArray(body.runs)) throw new Error(body.error ?? `HTTP ${res.status}`);
      render(body.runs);
      el.status.textContent = body.runs.length ? `共 ${body.runs.length} 条已生成` : "ai-runs 下还没有历史";
    } catch (err) {
      el.status.textContent = `读取失败：${err instanceof Error ? err.message : String(err)}（需要 pnpm dev）`;
    }
  }

  function render(runs: HistoryRun[]): void {
    if (runs.length === 0) {
      const empty = document.createElement("li");
      empty.className = "history-empty";
      empty.textContent = "还没有历史记录。先用上方的 AI 生成一条。";
      el.list.replaceChildren(empty);
      return;
    }
    el.list.replaceChildren(
      ...runs.map((run) => {
        const li = document.createElement("li");
        const btn = document.createElement("button");
        btn.type = "button";
        btn.className = "history-item";
        const topic = document.createElement("span");
        topic.className = "h-topic";
        topic.textContent = run.question || run.runId;
        const meta = document.createElement("span");
        meta.className = "h-meta";
        const publishError = run.publish?.error ?? run.buildError;
        const parts = [
          whenLabel(run.createdAt),
          run.label ?? run.domain ?? run.source ?? "",
          run.model ?? "",
          run.explanationUnits ? "解释单元" : "",
          run.publish?.commit === "pointer-failed" ? "发布指针未切换" : publishError ? "发布记录失败" : "",
          run.timing ? timingSummary(run.timing) : "",
        ].filter((p) => p);
        meta.textContent = parts.join(" · ");
        btn.title = [run.runId, publishError ? `发布记录失败：${publishError}` : "", run.timing ? timingDetail(run.timing) : ""].filter(Boolean).join("\n");
        if (run.status && run.status !== "completed") {
          const bad = document.createElement("span");
          bad.className = "h-bad";
          bad.textContent = run.status;
          meta.appendChild(bad);
        }
        btn.append(topic, meta);
        btn.addEventListener("click", () => void load(run, btn));
        li.append(btn);
        return li;
      })
    );
  }

  async function playableOf(run: HistoryRun): Promise<{ playable: string; version: PlayableVersion }> {
    const res = await fetch(`/api/runs/playable?runId=${encodeURIComponent(run.runId)}`);
    const body = (await res.json()) as {
      ok?: boolean;
      playable?: string;
      error?: string;
      playableId?: string;
      buildId?: string;
      publishedAt?: string;
      audio?: PlayableAudio;
    };
    if (!res.ok || !body.ok || !body.playable) throw new Error(body.error ?? `HTTP ${res.status}`);
    return {
      playable: body.playable,
      version: {
        ...(body.playableId ? { playableId: body.playableId } : {}),
        ...(body.buildId ? { buildId: body.buildId } : {}),
        ...(body.publishedAt ? { publishedAt: body.publishedAt } : {}),
        ...(body.audio ? { audio: body.audio } : {}),
      },
    };
  }

  async function answerOf(run: HistoryRun): Promise<AnswerDocument> {
    const res = await fetch(`/api/runs/answer?runId=${encodeURIComponent(run.runId)}`);
    const body = (await res.json()) as { ok?: boolean; answer?: AnswerDocument; error?: string };
    if (!res.ok || !body.ok || !body.answer) throw new Error(body.error ?? `HTTP ${res.status}`);
    return body.answer;
  }

  async function load(run: HistoryRun, btn?: HTMLButtonElement): Promise<void> {
    if (btn) btn.disabled = true;
    el.status.textContent = "加载中…";
    try {
      if (run.kind === "answer") {
        onAnswer(run, await answerOf(run));
        setOpen(false);
        return;
      }
      if (run.kind === "mixed") {
        const [playable, answer] = await Promise.all([playableOf(run), answerOf(run).catch(() => undefined)]);
        onPlayable(run, playable.playable, playable.version);
        if (answer) onAnswer(run, answer);
        setOpen(false);
        return;
      }
      const playable = await playableOf(run);
      onPlayable(run, playable.playable, playable.version);
      setOpen(false);
    } catch (err) {
      el.status.textContent = `加载失败：${err instanceof Error ? err.message : String(err)}`;
    } finally {
      if (btn) btn.disabled = false;
    }
  }

  el.toggle.addEventListener("click", () => setOpen(el.panel.hidden));
  el.close.addEventListener("click", () => setOpen(false));
  el.refresh.addEventListener("click", () => void fetchHistory());
}
