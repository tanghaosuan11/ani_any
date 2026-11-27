import type { Diagnostic, Scene, TimelineEntry } from "@aniany/contracts";
import type { PlacedNode } from "./layout";
import { readRegion } from "./layout-shared";

/**
 * 版式规则（时间维度）：同时可见的内容块不能互相压住。
 *
 * 只在 timeline 之后做——同一位置上逐拍替换的分镜在静态几何里是重叠的，
 * 但它们从不同时可见。判定用「可见区间的中点」采样：交叉淡入淡出的短重叠不算。
 *
 * 不参与：依附节点（按宿主部件定位，允许压住宿主）、浮层压题板（浮层本就盖在题板上）、
 * 浮层之间（同一位置的多拍浮层）。
 */

const TOLERANCE = 2;
const MAX_PER_SCENE = 4;

interface Span {
  from: number;
  to: number;
}

function spansOf(entries: readonly TimelineEntry[], sceneId: string, sceneEnd: number): Map<string, Span[]> {
  const events = entries.flatMap((entry) =>
    entry.sceneId === sceneId && (entry.kind === "show" || entry.kind === "hide")
      ? [{ kind: entry.kind, nodeId: entry.nodeId, at: entry.at }]
      : []
  );
  events.sort((a, b) => a.at - b.at);
  const spans = new Map<string, Span[]>();
  const open = new Map<string, number>();
  const push = (nodeId: string, span: Span) => {
    if (span.to - span.from <= 0) return;
    const list = spans.get(nodeId) ?? [];
    list.push(span);
    spans.set(nodeId, list);
  };
  for (const entry of events) {
    if (entry.kind === "show") {
      if (!open.has(entry.nodeId)) open.set(entry.nodeId, entry.at);
      continue;
    }
    const from = open.get(entry.nodeId);
    if (from === undefined) continue;
    push(entry.nodeId, { from, to: entry.at });
    open.delete(entry.nodeId);
  }
  for (const [nodeId, from] of open) push(nodeId, { from, to: sceneEnd });
  return spans;
}

function visibleAt(spans: Map<string, Span[]>, nodeId: string, time: number): boolean {
  return (spans.get(nodeId) ?? []).some((span) => time >= span.from && time < span.to);
}

function overlap(a: PlacedNode, b: PlacedNode): { width: number; height: number } | undefined {
  const width = Math.min(a.x + a.width, b.x + b.width) - Math.max(a.x, b.x);
  const height = Math.min(a.y + a.height, b.y + b.height) - Math.max(a.y, b.y);
  return width > TOLERANCE && height > TOLERANCE ? { width, height } : undefined;
}

export function contentOverlapDiagnostics(
  scenes: readonly Scene[],
  nodesByScene: ReadonlyMap<string, readonly PlacedNode[]>,
  entries: readonly TimelineEntry[],
  sceneEnds: ReadonlyMap<string, number>
): Diagnostic[] {
  const diagnostics: Diagnostic[] = [];

  for (const scene of scenes) {
    const placed = nodesByScene.get(scene.id) ?? [];
    const board = new Set(scene.nodes.filter((node) => readRegion(node) === "board").map((node) => node.id));
    const overlay = new Set(scene.nodes.filter((node) => node.layoutIntent?.region === "overlay").map((node) => node.id));
    const attached = new Set(scene.nodes.filter((node) => node.layoutIntent?.attach !== undefined).map((node) => node.id));
    const spans = spansOf(entries, scene.id, sceneEnds.get(scene.id) ?? 0);

    // 采样点：每个节点可见区间的中点——交叉淡入的短暂重叠不落在这个点上。
    const samples = [...new Set([...spans.values()].flat().map((span) => Math.round((span.from + span.to) / 2)))].sort((a, b) => a - b);
    const reported = new Set<string>();

    for (const time of samples) {
      const visible = placed.filter((node) => !attached.has(node.id) && visibleAt(spans, node.id, time));
      for (let i = 0; i < visible.length && reported.size < MAX_PER_SCENE; i++) {
        for (let j = i + 1; j < visible.length && reported.size < MAX_PER_SCENE; j++) {
          const a = visible[i]!;
          const b = visible[j]!;
          // 浮层本来就盖在题板上；同位置的多拍浮层互不参与。
          if (overlay.has(a.id) && (overlay.has(b.id) || board.has(b.id))) continue;
          if (overlay.has(b.id) && board.has(a.id)) continue;
          const hit = overlap(a, b);
          if (!hit) continue;
          const key = [a.id, b.id].sort().join("|");
          if (reported.has(key)) continue;
          reported.add(key);
          diagnostics.push({
            code: "COMPILE_OVERLAP",
            severity: "warning",
            message: `节点 ${a.id} 与 ${b.id} 在 ${time}ms 同时可见且重叠 ${Math.round(hit.width)}×${Math.round(hit.height)}px`,
            targetRef: a.id,
            details: { other: b.id, at: time, width: Math.round(hit.width), height: Math.round(hit.height) },
          });
        }
      }
    }
  }
  return diagnostics;
}
