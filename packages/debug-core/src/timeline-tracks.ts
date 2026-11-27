import type { PlaybackEngine } from "@aniany/runtime";

export interface Bar {
  start: number;
  end: number;
  kind: string;
  label: string;
}

export interface Track {
  key: string;
  label: string;
  nodeId?: string;
  bars: Bar[];
}

export const KIND_CLASS: Record<string, string> = {
  show: "bg-sky-400/80",
  hide: "bg-slate-400/70",
  move: "bg-violet-400/80",
  tween: "bg-amber-400/80",
  morph: "bg-pink-400/80",
  highlight: "bg-emerald-400/80",
  narration: "bg-slate-400/60",
  camera: "bg-indigo-400/70",
};

const MAX_TRACKS = 14;

export function entrySpan(item: Record<string, unknown>): { start: number; end: number } | undefined {
  if (typeof item.at === "number") {
    const duration = typeof item.duration === "number" ? item.duration : 0;
    return { start: item.at, end: item.at + Math.max(duration, 0) };
  }
  const keyframes = item.keyframes;
  if (Array.isArray(keyframes) && keyframes.length > 0) {
    const times = keyframes.map((frame) => (frame as { at?: number }).at).filter((at): at is number => typeof at === "number");
    if (times.length > 0) return { start: Math.min(...times), end: Math.max(...times) };
  }
  return undefined;
}

export function buildTracks(engine: PlaybackEngine): Track[] {
  const doc = engine.document;
  const byNode = new Map<string, Bar[]>();
  const narration: Bar[] = [];
  for (const item of doc.timeline) {
    const span = entrySpan(item as Record<string, unknown>);
    if (!span) continue;
    if (item.kind === "narration") {
      narration.push({ ...span, kind: "narration", label: `旁白：${item.text.slice(0, 40)}` });
      continue;
    }
    if (!("nodeId" in item) || typeof item.nodeId !== "string") continue;
    const list = byNode.get(item.nodeId) ?? [];
    list.push({ ...span, kind: item.kind, label: `${item.nodeId} · ${item.kind} @ ${(span.start / 1000).toFixed(2)}s` });
    byNode.set(item.nodeId, list);
  }

  const tracks: Track[] = [...byNode.entries()]
    .map(([nodeId, bars]) => ({ key: nodeId, label: nodeId, nodeId, bars: bars.sort((a, b) => a.start - b.start) }))
    .sort((a, b) => (a.bars[0]?.start ?? 0) - (b.bars[0]?.start ?? 0));

  const kept = tracks.slice(0, MAX_TRACKS);
  const rest = tracks.slice(MAX_TRACKS);
  if (rest.length > 0) {
    kept.push({
      key: "__more",
      label: `其余 ${rest.length} 个节点`,
      bars: rest.flatMap((track) => track.bars),
    });
  }

  const camera = doc.camera ?? [];
  if (camera.length > 0) {
    const bars: Bar[] = [];
    for (let i = 0; i < camera.length; i++) {
      const current = camera[i]!;
      const next = camera[i + 1];
      const end = next ? next.at : doc.duration;
      if (end > current.at) {
        bars.push({ start: current.at, end, kind: "camera", label: `相机 cx=${Math.round(current.cx)} cy=${Math.round(current.cy)} zoom=${current.zoom.toFixed(2)}` });
      }
    }
    if (bars.length > 0) kept.push({ key: "__camera", label: "相机", bars });
  }

  if (narration.length > 0) kept.push({ key: "__narration", label: "旁白", bars: narration });

  return kept;
}
