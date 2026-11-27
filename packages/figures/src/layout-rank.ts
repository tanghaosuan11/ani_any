import type { Diagnostic, FigureGraph, FigureNode, Vec2 } from "@aniany/contracts";
import { DEFAULT_GAP, DEFAULT_PADDING, type FigureLayoutContext, type FigureLayoutResult, type FigureLayoutStrategy, type FigureNodePlacement, canvasOf, centeredNodeAt, figureNodeSize, warn } from "./layout-core";

/** 示意图布局的一部分：分层布局（简化 Sugiyama）（入口与总体说明见 layout.ts）。 */

/* ---- rank：分层布局 ---- */

/**
 * 分层布局（简化的 Sugiyama）：
 * 1. 去环：按声明顺序深度优先，把指回祖先的边临时反向；
 * 2. 分层：最长路径（每个节点在所有前驱之后）；
 * 3. 长边：跨多层的边在每个中间层放一个虚拟节点（占一条窄通道），连线从通道里横穿该层，不压住同层的框；
 * 4. 层内排序：按相邻层邻居的平均位置（重心）来回排几遍，取交叉最少的一次；交叉一样多时保留原顺序
 *    （没有长边、没有交叉的图与旧布局完全一致）；
 * 5. 摆放：交叉轴先叠放居中，再对齐到相邻层邻居的中位位置（保持顺序与间距，见 alignCross）；
 *    长边的途经点 = 各通道的入口与出口。
 * 纯函数、确定性。
 */

/** 虚拟节点（长边通道）沿交叉轴占的宽度。 */
const LANE_SIZE = 8;
const ORDER_SWEEPS = 8;

interface Slot {
  id: string;
  /** 真实节点；虚拟节点为 undefined。 */
  node?: FigureNode;
}

interface LayerEdge {
  from: string;
  to: string;
}

/** 去环：深度优先（按声明顺序），指向栈上节点的边为回边。返回回边 id 集合。 */
function backEdges(graph: FigureGraph, ids: ReadonlySet<string>): Set<string> {
  const out = new Map<string, Array<{ id: string; to: string }>>();
  for (const edge of graph.edges ?? []) {
    if (!ids.has(edge.from.node) || !ids.has(edge.to.node) || edge.from.node === edge.to.node) continue;
    const list = out.get(edge.from.node) ?? [];
    list.push({ id: edge.id, to: edge.to.node });
    out.set(edge.from.node, list);
  }
  const state = new Map<string, "open" | "done">();
  const back = new Set<string>();
  const visit = (id: string) => {
    state.set(id, "open");
    for (const next of out.get(id) ?? []) {
      const s = state.get(next.to);
      if (s === "open") back.add(next.id);
      else if (!s) visit(next.to);
    }
    state.set(id, "done");
  };
  for (const node of graph.nodes ?? []) if (!state.has(node.id)) visit(node.id);
  return back;
}

/** 最长路径分层（输入已无环）。 */
function longestPathRanks(nodes: readonly FigureNode[], edges: readonly LayerEdge[]): Map<string, number> {
  const indegree = new Map(nodes.map((n) => [n.id, 0]));
  const out = new Map<string, string[]>(nodes.map((n) => [n.id, []]));
  for (const edge of edges) {
    out.get(edge.from)!.push(edge.to);
    indegree.set(edge.to, indegree.get(edge.to)! + 1);
  }
  const ranks = new Map(nodes.map((n) => [n.id, 0]));
  const queue = nodes.filter((n) => indegree.get(n.id) === 0).map((n) => n.id);
  while (queue.length > 0) {
    const id = queue.shift()!;
    for (const next of out.get(id)!) {
      ranks.set(next, Math.max(ranks.get(next)!, ranks.get(id)! + 1));
      indegree.set(next, indegree.get(next)! - 1);
      if (indegree.get(next) === 0) queue.push(next);
    }
  }
  return ranks;
}

/** 相邻两层之间的交叉数（两两比较，图小，直接算）。 */
function crossingsBetween(upper: readonly Slot[], lower: readonly Slot[], segments: readonly LayerEdge[]): number {
  const posU = new Map(upper.map((s, i) => [s.id, i]));
  const posL = new Map(lower.map((s, i) => [s.id, i]));
  const pairs = segments
    .filter((e) => posU.has(e.from) && posL.has(e.to))
    .map((e) => [posU.get(e.from)!, posL.get(e.to)!] as const);
  let count = 0;
  for (let i = 0; i < pairs.length; i++) {
    for (let j = i + 1; j < pairs.length; j++) {
      const [a1, b1] = pairs[i]!;
      const [a2, b2] = pairs[j]!;
      if ((a1 - a2) * (b1 - b2) < 0) count++;
    }
  }
  return count;
}

function totalCrossings(layers: readonly Slot[][], segments: readonly LayerEdge[]): number {
  let sum = 0;
  for (let r = 0; r + 1 < layers.length; r++) sum += crossingsBetween(layers[r]!, layers[r + 1]!, segments);
  return sum;
}

/** 按邻居（在参照层里的位置）的平均值重排一层；没有邻居的保持当前位置。稳定排序。 */
function reorderByBarycenter(layer: Slot[], reference: readonly Slot[], neighbors: (id: string) => string[]): Slot[] {
  const pos = new Map(reference.map((s, i) => [s.id, i]));
  const keyed = layer.map((slot, index) => {
    const ps = neighbors(slot.id).map((id) => pos.get(id)).filter((p): p is number => p !== undefined);
    return { slot, index, key: ps.length > 0 ? ps.reduce((a, b) => a + b, 0) / ps.length : index };
  });
  keyed.sort((a, b) => a.key - b.key || a.index - b.index);
  return keyed.map((k) => k.slot);
}

function orderLayers(layers: Slot[][], segments: readonly LayerEdge[]): Slot[][] {
  const preds = new Map<string, string[]>();
  const succs = new Map<string, string[]>();
  for (const seg of segments) {
    (preds.get(seg.to) ?? preds.set(seg.to, []).get(seg.to)!).push(seg.from);
    (succs.get(seg.from) ?? succs.set(seg.from, []).get(seg.from)!).push(seg.to);
  }
  let best = layers.map((l) => [...l]);
  let bestCount = totalCrossings(best, segments);
  let current = best.map((l) => [...l]);
  for (let sweep = 0; sweep < ORDER_SWEEPS && bestCount > 0; sweep++) {
    if (sweep % 2 === 0) {
      for (let r = 1; r < current.length; r++) current[r] = reorderByBarycenter(current[r]!, current[r - 1]!, (id) => preds.get(id) ?? []);
    } else {
      for (let r = current.length - 2; r >= 0; r--) current[r] = reorderByBarycenter(current[r]!, current[r + 1]!, (id) => succs.get(id) ?? []);
    }
    const count = totalCrossings(current, segments);
    if (count < bestCount) {
      bestCount = count;
      best = current.map((l) => [...l]);
    }
  }
  return best;
}

const ALIGN_PASSES = 4;

/** 邻居位置的中位数（偶数个取两个中位的平均，避免整条链来回漂移）。 */
function median(values: readonly number[]): number {
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 === 1 ? sorted[mid]! : (sorted[mid - 1]! + sorted[mid]!) / 2;
}

/** 离某个邻居只差这么多时直接对齐过去。 */
const SNAP_DISTANCE = 30;

/**
 * 在保持顺序与最小间距（pos[i+1] - pos[i] ≥ sep[i]）的前提下，让各位置离期望值的平方偏差最小：
 * 换元 q[i] = pos[i] - 累计间距 后约束变成 q 单调不减，用「相邻违序合并」（PAV）求保序回归。
 */
function packLayer(desired: readonly number[], seps: readonly number[]): number[] {
  const offsets: number[] = [0];
  for (let i = 0; i < seps.length; i++) offsets.push(offsets[i]! + seps[i]!);
  const blocks: Array<{ sum: number; count: number }> = [];
  desired.forEach((d, i) => {
    blocks.push({ sum: d - offsets[i]!, count: 1 });
    while (blocks.length > 1) {
      const last = blocks[blocks.length - 1]!;
      const prev = blocks[blocks.length - 2]!;
      if (prev.sum / prev.count <= last.sum / last.count) break;
      blocks.pop();
      prev.sum += last.sum;
      prev.count += last.count;
    }
  });
  const q = blocks.flatMap((b) => Array.from({ length: b.count }, () => b.sum / b.count));
  return q.map((v, i) => v + offsets[i]!);
}

/**
 * 交叉轴坐标分配：初始为每层叠放居中；然后上下来回几遍，每层把各槽位挪向相邻层邻居的中位位置
 * （没有邻居的保持不动），用 packLayer 保证不重叠、不改顺序；再把离某个邻居很近的槽位吸附对齐；
 * 最后整体平移，使最上沿留出 padding。
 * 效果：同一条链上的节点与长边通道尽量排成一线，连线更直。
 */
function alignCross(
  layers: readonly Slot[][],
  segments: readonly LayerEdge[],
  crossOf: (slot: Slot) => number,
  gap: number,
  padding: number,
  maxCross: number
): Map<string, number> {
  const center = new Map<string, number>();
  for (const layer of layers) {
    let offset = padding + (maxCross - (layer.reduce((sum, s) => sum + crossOf(s), 0) + gap * Math.max(0, layer.length - 1))) / 2;
    for (const slot of layer) {
      center.set(slot.id, offset + crossOf(slot) / 2);
      offset += crossOf(slot) + gap;
    }
  }
  const preds = new Map<string, string[]>();
  const succs = new Map<string, string[]>();
  for (const seg of segments) {
    (preds.get(seg.to) ?? preds.set(seg.to, []).get(seg.to)!).push(seg.from);
    (succs.get(seg.from) ?? succs.set(seg.from, []).get(seg.from)!).push(seg.to);
  }
  const realign = (layer: readonly Slot[], neighbors: (id: string) => string[]) => {
    const desired = layer.map((slot) => {
      const ps = neighbors(slot.id).map((id) => center.get(id)!);
      return ps.length > 0 ? median(ps) : center.get(slot.id)!;
    });
    const seps = layer.slice(1).map((slot, i) => crossOf(layer[i]!) / 2 + gap + crossOf(slot) / 2);
    packLayer(desired, seps).forEach((pos, i) => center.set(layer[i]!.id, pos));
  };
  for (let pass = 0; pass < ALIGN_PASSES; pass++) {
    if (pass % 2 === 0) for (let r = 1; r < layers.length; r++) realign(layers[r]!, (id) => preds.get(id) ?? []);
    else for (let r = layers.length - 2; r >= 0; r--) realign(layers[r]!, (id) => succs.get(id) ?? []);
  }
  // 吸附：离最近的邻居不到 SNAP_DISTANCE、挪过去也不挤到同层相邻槽位时，直接对齐。
  for (const order of [layers, [...layers].reverse()]) {
    for (const layer of order) {
      layer.forEach((slot, i) => {
        const pos = center.get(slot.id)!;
        const near = [...(preds.get(slot.id) ?? []), ...(succs.get(slot.id) ?? [])]
          .map((id) => center.get(id)!)
          .filter((p) => Math.abs(p - pos) <= SNAP_DISTANCE)
          .sort((a, b) => Math.abs(a - pos) - Math.abs(b - pos))[0];
        if (near === undefined) return;
        const prev = layer[i - 1];
        const next = layer[i + 1];
        const fitsPrev = !prev || near - center.get(prev.id)! >= crossOf(prev) / 2 + gap + crossOf(slot) / 2;
        const fitsNext = !next || center.get(next.id)! - near >= crossOf(slot) / 2 + gap + crossOf(next) / 2;
        if (fitsPrev && fitsNext) center.set(slot.id, near);
      });
    }
  }
  const top = Math.min(...layers.flat().map((slot) => center.get(slot.id)! - crossOf(slot) / 2));
  for (const [id, pos] of center) center.set(id, pos - top + padding);
  return center;
}

function layeredLayout(graph: FigureGraph, ctx: FigureLayoutContext): FigureLayoutResult {
  const nodes = graph.nodes ?? [];
  const gap = ctx.gap ?? graph.layoutHints?.gap ?? DEFAULT_GAP;
  const padding = ctx.padding ?? DEFAULT_PADDING;
  const horizontal = (graph.layoutHints?.direction ?? "horizontal") === "horizontal";
  const ids = new Set(nodes.map((n) => n.id));
  const diagnostics: Diagnostic[] = [];

  // 去环后分层。
  const back = backEdges(graph, ids);
  if (back.size > 0) diagnostics.push(warn("FIGURE_LAYOUT_CYCLE", `图存在环，分层时临时反转了 ${back.size} 条边`));
  const valid = (graph.edges ?? []).filter((e) => ids.has(e.from.node) && ids.has(e.to.node) && e.from.node !== e.to.node);
  const oriented = valid.map((e) => ({ id: e.id, ...(back.has(e.id) ? { from: e.to.node, to: e.from.node } : { from: e.from.node, to: e.to.node }) }));
  const ranks = longestPathRanks(nodes, oriented);
  const rankCount = Math.max(0, ...ranks.values()) + 1;

  // 长边拆成逐层的段，中间层放虚拟节点。
  const layers: Slot[][] = Array.from({ length: rankCount }, () => []);
  for (const node of nodes) layers[ranks.get(node.id)!]!.push({ id: node.id, node });
  const segments: LayerEdge[] = [];
  const chains = new Map<string, string[]>();
  for (const edge of oriented) {
    const from = ranks.get(edge.from)!;
    const to = ranks.get(edge.to)!;
    const chain: string[] = [];
    let prev = edge.from;
    for (let r = from + 1; r < to; r++) {
      const dummy = `~${edge.id}~${r}`;
      layers[r]!.push({ id: dummy });
      chain.push(dummy);
      segments.push({ from: prev, to: dummy });
      prev = dummy;
    }
    segments.push({ from: prev, to: edge.to });
    if (chain.length > 0) chains.set(edge.id, chain);
  }

  // 层内排序。
  const ordered = orderLayers(layers, segments);

  // 摆放：主轴是层的方向，交叉轴是层内叠放方向。
  const sizes = new Map(nodes.map((n) => [n.id, figureNodeSize(n, ctx)]));
  const crossOf = (slot: Slot) => (slot.node ? (horizontal ? sizes.get(slot.id)!.height : sizes.get(slot.id)!.width) : LANE_SIZE);
  const mainOf = (slot: Slot) => (slot.node ? (horizontal ? sizes.get(slot.id)!.width : sizes.get(slot.id)!.height) : 0);
  const layerCross = ordered.map((layer) => layer.reduce((sum, s) => sum + crossOf(s), 0) + gap * Math.max(0, layer.length - 1));
  const layerMain = ordered.map((layer) => Math.max(0, ...layer.map(mainOf)));
  const maxCross = Math.max(0, ...layerCross);
  const mainGap = ctx.mainGap ?? gap;
  const totalMain = padding * 2 + layerMain.reduce((a, b) => a + b, 0) + Math.max(0, rankCount - 1) * mainGap;

  // 交叉轴坐标：先每层叠放居中，再对齐到相邻层邻居的中位位置（保持层内顺序与间距）。
  const center = alignCross(ordered, segments, crossOf, gap, padding, maxCross);
  const crossExtent = Math.max(0, ...ordered.flat().map((slot) => center.get(slot.id)! + crossOf(slot) / 2)) + padding;

  const placements: FigureNodePlacement[] = [];
  const lanes = new Map<string, { start: Vec2; end: Vec2 }>();
  const point = (main: number, cross: number): Vec2 => (horizontal ? { x: main, y: cross } : { x: cross, y: main });
  let mainOffset = padding;
  ordered.forEach((layer, r) => {
    for (const slot of layer) {
      const crossCenter = center.get(slot.id)!;
      if (slot.node) {
        const node = slot.node;
        placements.push({
          id: node.id,
          at: centeredNodeAt(node, point(mainOffset + layerMain[r]! / 2, crossCenter), ctx),
          ...(typeof node.data?.rotate === "number" ? { rotate: node.data.rotate } : {}),
          ...(typeof node.data?.scale === "number" ? { scale: node.data.scale } : {}),
        });
      } else {
        lanes.set(slot.id, { start: point(mainOffset, crossCenter), end: point(mainOffset + layerMain[r]!, crossCenter) });
      }
    }
    mainOffset += layerMain[r]! + mainGap;
  });
  // placements 按原图声明顺序输出。
  const order = new Map(nodes.map((n, i) => [n.id, i]));
  placements.sort((a, b) => order.get(a.id)! - order.get(b.id)!);

  // 长边途经点：按原始方向（起点 → 终点）排列；被反转的边倒过来。
  const edges = [...chains].map(([id, chain]) => {
    const via = chain.flatMap((dummy) => {
      const lane = lanes.get(dummy)!;
      return [lane.start, lane.end];
    });
    return { id, via: back.has(id) ? via.reverse() : via };
  });

  const contentWidth = horizontal ? totalMain : crossExtent;
  const contentHeight = horizontal ? crossExtent : totalMain;
  return {
    nodes: placements,
    ...(edges.length > 0 ? { edges } : {}),
    canvas: { width: Math.max(ctx.width ?? 0, Math.ceil(contentWidth)), height: Math.max(ctx.height ?? 0, Math.ceil(contentHeight)) },
    diagnostics,
  };
}

export const rankLayout: FigureLayoutStrategy = {
  // 去环、长边虚拟节点与途经点、重心排序减少交叉、交叉轴对齐到邻居中位位置（连线更直）。
  id: "figure.layout.rank/3",
  layout(graph, ctx) {
    if ((graph.nodes ?? []).length === 0) return { nodes: [], canvas: canvasOf(0, 0, ctx), diagnostics: [] };
    return layeredLayout(graph, ctx);
  },
};
