import type { PlaybackEngine } from "@aniany/runtime";

/** 章节（每幕一章）：进度条刻度、章节标签与逐幕跳转用。 */
export interface Chapter {
  at: number;
  end: number;
  sceneId: string;
  label: string;
}

function firstNarrationFor(engine: PlaybackEngine, sceneId: string): string | undefined {
  const entry = engine.document.timeline.find((e) => e.kind === "narration" && e.sceneId === sceneId);
  return entry?.kind === "narration" ? entry.text : undefined;
}

/** 按每幕第一次出现的时刻切章节；标签取该幕第一句旁白（过长截断），没有旁白时为「第 N 幕」。 */
export function deriveChapters(engine: PlaybackEngine): Chapter[] {
  const starts = new Map<string, number>();
  for (const entry of engine.document.timeline) {
    if (entry.kind === "show" && entry.nodeId.startsWith("scene:")) {
      if (!starts.has(entry.sceneId)) starts.set(entry.sceneId, entry.at);
    }
  }
  const ordered = [...starts.entries()]
    .map(([sceneId, at]) => ({ sceneId, at }))
    .sort((a, b) => a.at - b.at);

  if (ordered.length === 0) {
    return [{ at: 0, end: engine.duration, sceneId: "all", label: "全片" }];
  }

  return ordered.map((entry, i) => {
    const end = ordered[i + 1]?.at ?? engine.duration;
    const text = firstNarrationFor(engine, entry.sceneId)?.trim();
    const label = text ? (text.length > 14 ? `${text.slice(0, 14)}…` : text) : `第 ${i + 1} 幕`;
    return { ...entry, end, label };
  });
}

type Timed = Pick<PlaybackEngine, "duration"> & { document: Pick<PlaybackEngine["document"], "timeline"> };

/** 每个分镜的时间区间：起点取它第一句旁白（每个分镜都有旁白，且从分镜开头讲起），终点到下一个分镜开始。 */
function beatSpans(engine: Timed): Array<{ key: string; start: number; end: number }> {
  const starts = new Map<string, number>();
  for (const entry of engine.document.timeline) {
    if (entry.kind !== "narration") continue;
    const key = `${entry.sceneId}:${entry.beatId}`;
    starts.set(key, Math.min(starts.get(key) ?? Infinity, entry.at));
  }
  const ordered = [...starts.entries()].sort((a, b) => a[1] - b[1]);
  return ordered.map(([key, start], i) => ({ key, start, end: ordered[i + 1]?.[1] ?? engine.duration }));
}

/**
 * 同一节课换版本时的时刻对应：落在哪个分镜、讲到分镜的几成，就对到新版本同一分镜的同样位置。
 * 新版本可能加长了某些分镜（如情景浮层要等分批出现），按绝对时刻对齐会错位；找不到同一分镜时按绝对时刻截断。
 */
export function mapTimeAcrossVersions(from: Timed, to: Timed, time: number): number {
  const source = beatSpans(from).find((span) => time >= span.start && time < span.end);
  const target = source && beatSpans(to).find((span) => span.key === source.key);
  if (!source || !target) return Math.min(time, to.duration);
  const progress = (time - source.start) / Math.max(1, source.end - source.start);
  return target.start + progress * (target.end - target.start);
}

/** 当前时刻所在章节的下标（超出末尾时取最后一章）。 */
export function activeChapterIndex(chapters: readonly Chapter[], time: number): number {
  const index = chapters.findIndex((c) => time >= c.at && time < c.end);
  return index >= 0 ? index : Math.max(0, chapters.length - 1);
}
