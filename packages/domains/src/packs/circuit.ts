import { FigurePlanSchema, type Diagnostic, type DiagramSpec, type DirectionPolicy, type DomainComposer, type DomainPack, type FigureGraph, type FigurePlan } from "@aniany/contracts";
import { circuitSymbols, figureToDiagramSpec } from "@aniany/components";
import {
  centeredNodeAt,
  figureNodeSize,
  gridLayout,
  layoutFigure,
  normalizeFigurePlan,
  type FigureLayoutContext,
  type FigureLayoutResult,
  type FigureLayoutStrategy,
  type FigureSymbolMetrics,
} from "@aniany/figures";

/**
 * 电路领域策略（domain pack 层）。
 *
 * 只依赖 contracts / figures / components。电路逻辑留在本包，图编译不进 engine；
 * 布局策略通过 FigureLayoutStrategy 注入。
 */

export function circuitSymbolMetrics(symbol: string): FigureSymbolMetrics | undefined {
  const def = circuitSymbols[symbol];
  if (!def) return undefined;
  return { bounds: def.bounds, pins: def.pins, ...(def.pivot ? { pivot: def.pivot } : {}) };
}

/** 轨道四周留出标注空间：元件名 / 电流方向写在轨道外侧，不压导线。 */
export const CIRCUIT_PADDING = 56;

/** 简单回路：每个节点度 2、连通、首尾闭合。返回按回路顺序排列的 node id。 */
function simpleCycleOrder(graph: FigureGraph): string[] | undefined {
  const nodes = (graph.nodes ?? []).map((n) => n.id);
  if (nodes.length < 2) return undefined;

  const adj = new Map<string, string[]>(nodes.map((id) => [id, []]));
  for (const edge of graph.edges ?? []) {
    if (!adj.has(edge.from.node) || !adj.has(edge.to.node)) continue;
    if (edge.from.node === edge.to.node) continue;
    adj.get(edge.from.node)!.push(edge.to.node);
    adj.get(edge.to.node)!.push(edge.from.node);
  }

  // 两节点双导线：多重图里的 2-环，常见于电池 + 单一负载。
  if (nodes.length === 2) {
    const [a, b] = nodes as [string, string];
    const ab = (adj.get(a) ?? []).filter((n) => n === b).length;
    const ba = (adj.get(b) ?? []).filter((n) => n === a).length;
    return ab >= 2 && ba >= 2 ? [a, b] : undefined;
  }

  for (const list of adj.values()) if (list.length !== 2) return undefined;

  const start = nodes[0]!;
  const order = [start];
  const seen = new Set([start]);
  let prev: string | undefined;
  let cur = start;

  while (order.length < nodes.length) {
    const neighbors = adj.get(cur)!;
    const next = neighbors.find((n) => n !== prev && !seen.has(n)) ?? neighbors.find((n) => !seen.has(n));
    if (!next) return undefined;
    order.push(next);
    seen.add(next);
    prev = cur;
    cur = next;
  }
  if (!adj.get(cur)!.includes(start)) return undefined;
  return order;
}

/** 非简单回路：从电源/首节点 BFS 分层，按 rank 分列（串联向右、并联上下）。 */
function branchLayout(graph: FigureGraph, ctx: FigureLayoutContext): FigureLayoutResult | undefined {
  const nodes = graph.nodes ?? [];
  if (nodes.length === 0) return { nodes: [], canvas: { width: 0, height: 0 }, diagnostics: [] };

  const adj = new Map<string, string[]>(nodes.map((n) => [n.id, []]));
  for (const edge of graph.edges ?? []) {
    if (!adj.has(edge.from.node) || !adj.has(edge.to.node)) continue;
    if (edge.from.node === edge.to.node) continue;
    adj.get(edge.from.node)!.push(edge.to.node);
    adj.get(edge.to.node)!.push(edge.from.node);
  }

  const source = nodes.find((n) => n.symbol === "battery") ?? nodes[0]!;
  const rank = new Map<string, number>([[source.id, 0]]);
  const queue = [source.id];
  while (queue.length > 0) {
    const current = queue.shift()!;
    const nextRank = rank.get(current)! + 1;
    for (const neighbor of adj.get(current) ?? []) {
      if (rank.has(neighbor)) continue;
      rank.set(neighbor, nextRank);
      queue.push(neighbor);
    }
  }
  if (rank.size !== nodes.length) return undefined;

  const ranks = new Map<number, typeof nodes>();
  for (const node of nodes) {
    const r = rank.get(node.id) ?? 0;
    const list = ranks.get(r) ?? [];
    list.push(node);
    ranks.set(r, list);
  }
  const orderedRanks = [...ranks.entries()].sort((a, b) => a[0] - b[0]);
  const sizes = new Map(nodes.map((n) => [n.id, figureNodeSize(n, ctx)]));
  const maxWidth = Math.max(...[...sizes.values()].map((s) => s.width));
  const maxHeight = Math.max(...[...sizes.values()].map((s) => s.height));
  const padding = ctx.padding ?? CIRCUIT_PADDING;
  const gap = ctx.gap ?? 48;
  const maxRows = Math.max(...orderedRanks.map(([, list]) => list.length));
  const canvasWidth = padding * 2 + orderedRanks.length * maxWidth + (orderedRanks.length - 1) * gap;
  const canvasHeight = padding * 2 + maxRows * maxHeight + (maxRows - 1) * gap;

  const placements: FigureLayoutResult["nodes"] = [];
  orderedRanks.forEach(([, list], col) => {
    const stackHeight = list.length * maxHeight + (list.length - 1) * gap;
    const top = padding + (maxRows * maxHeight + (maxRows - 1) * gap - stackHeight) / 2;
    list.forEach((node, row) => {
      const center = {
        x: padding + col * (maxWidth + gap) + maxWidth / 2,
        y: top + row * (maxHeight + gap) + maxHeight / 2,
      };
      placements.push({ id: node.id, at: centeredNodeAt(node, center, ctx) });
    });
  });

  return {
    nodes: placements,
    canvas: {
      width: Math.max(ctx.width ?? 0, Math.ceil(canvasWidth)),
      height: Math.max(ctx.height ?? 0, Math.ceil(canvasHeight)),
    },
    diagnostics: [
      {
        code: "CIRCUIT_LAYOUT_BRANCH",
        severity: "warning",
        message: "非简单回路，使用分支/串联分层布局",
      },
    ],
  };
}

/**
 * 电路 rail 布局：
 * - 简单回路（含两节点双导线）→ 放到矩形轨道（上排从左到右，下排从右到左）；
 * - 非简单回路（并联/多回路）→ BFS 分层（串联向右、并联上下），不塞进 grid。
 */
export const circuitRailLayout: FigureLayoutStrategy = {
  id: "circuit.layout.rail/1",
  layout(graph, ctx) {
    const order = simpleCycleOrder(graph);
    if (!order) {
      const branch = branchLayout(graph, ctx);
      if (branch) return branch;
      const fallback = gridLayout.layout(graph, ctx);
      return {
        ...fallback,
        diagnostics: [
          ...fallback.diagnostics,
          { code: "CIRCUIT_LAYOUT_FALLBACK", severity: "warning", message: "回路不连通，rail 布局回退到 grid" },
        ],
      };
    }

    const padding = ctx.padding ?? CIRCUIT_PADDING;
    const gap = ctx.gap ?? 48;
    const byId = new Map((graph.nodes ?? []).map((n) => [n.id, n]));
    const nodes = order.map((id) => byId.get(id)!);
    const sizes = nodes.map((n) => figureNodeSize(n, ctx));
    const maxWidth = Math.max(...sizes.map((s) => s.width));
    const maxHeight = Math.max(...sizes.map((s) => s.height));

    if (nodes.length === 2) {
      const y = padding + maxHeight / 2;
      const placements = nodes.map((node, i) => ({
        id: node.id,
        at: centeredNodeAt(node, { x: padding + i * (maxWidth + gap) + maxWidth / 2, y }, ctx),
      }));
      return {
        nodes: placements,
        canvas: {
          width: Math.max(ctx.width ?? 0, Math.ceil(padding * 2 + 2 * maxWidth + gap)),
          height: Math.max(ctx.height ?? 0, Math.ceil(padding * 2 + maxHeight)),
        },
        diagnostics: [],
      };
    }

    const topCount = Math.ceil(nodes.length / 2);
    const cols = Math.max(topCount, nodes.length - topCount, 1);

    const canvasWidth = padding * 2 + cols * maxWidth + (cols - 1) * gap;
    const canvasHeight = padding * 2 + 2 * maxHeight + gap;

    const placements = nodes.map((node, i) => {
      const row = i < topCount ? 0 : 1;
      const col = i < topCount ? i : topCount - 1 - (i - topCount);
      const center = {
        x: padding + col * (maxWidth + gap) + maxWidth / 2,
        y: padding + row * (maxHeight + gap) + maxHeight / 2,
      };
      return { id: node.id, at: centeredNodeAt(node, center, ctx) };
    });

    return {
      nodes: placements,
      canvas: {
        width: Math.max(ctx.width ?? 0, Math.ceil(canvasWidth)),
        height: Math.max(ctx.height ?? 0, Math.ceil(canvasHeight)),
      },
      diagnostics: [],
    };
  },
};

export interface CompileCircuitOptions {
  width?: number;
  height?: number;
  gap?: number;
  padding?: number;
}

export interface CompiledCircuitFigure {
  spec: DiagramSpec;
  diagnostics: Diagnostic[];
  graph?: FigureGraph;
  layout?: FigureLayoutResult;
}

function emptySpec(options: CompileCircuitOptions): DiagramSpec {
  return { canvas: { width: options.width ?? 400, height: options.height ?? 240 }, symbols: [], connectors: [] };
}

/**
 * FigurePlan → FigureGraph → rail 布局 → DiagramSpec。
 * 有 error 时仍返回 spec（best effort），调用方按 diagnostics 决定是否继续。
 */
/** 多学科同课时计划可能混入力学实体：只保留电路符号及两端都还在的关系。 */
function filterCircuitPlan(plan: FigurePlan): FigurePlan | undefined {
  const entities = plan.entities.filter((entity) => !entity.symbol || Boolean(circuitSymbols[entity.symbol!]));
  if (entities.length === 0) return undefined;
  const ids = new Set(entities.map((entity) => entity.id));
  return {
    ...plan,
    entities,
    relations: plan.relations.filter((relation) => ids.has(relation.from.entity) && ids.has(relation.to.entity)),
    ...(plan.annotations ? { annotations: plan.annotations.filter((annotation) => !annotation.target || ids.has(annotation.target.entity)) } : {}),
    ...(plan.interactions ? { interactions: plan.interactions.filter((interaction) => ids.has(interaction.target)) } : {}),
  };
}

export function compileCircuitFigure(plan: unknown, options: CompileCircuitOptions = {}): CompiledCircuitFigure {
  const parsed = FigurePlanSchema.safeParse(plan);
  const filtered = parsed.success ? filterCircuitPlan(parsed.data) : undefined;
  if (parsed.success && !filtered) {
    return {
      spec: emptySpec(options),
      diagnostics: [{ code: "CIRCUIT_NO_CIRCUIT_ENTITIES", severity: "error", message: "图计划里没有电路元件" }],
    };
  }
  // 多学科同课时：planFigure 已对整份计划 normalize；这里先过滤非电路实体，
  // 过滤后的输入需重新 normalize/validate，不能复用 planFigure 的 graph。
  const normalized = normalizeFigurePlan(filtered ?? plan, {
    portResolver: (symbol) => Object.keys(circuitSymbols[symbol]?.pins ?? {}),
  });
  const diagnostics: Diagnostic[] = [...normalized.diagnostics];
  if (!normalized.graph) return { spec: emptySpec(options), diagnostics };

  const layout = layoutFigure(normalized.graph, {
    mode: "rail",
    strategy: circuitRailLayout,
    symbols: circuitSymbolMetrics,
    dropOverlappingLabels: true,
    ...(options.width !== undefined ? { width: options.width } : {}),
    ...(options.height !== undefined ? { height: options.height } : {}),
    ...(options.gap !== undefined ? { gap: options.gap } : {}),
    ...(options.padding !== undefined ? { padding: options.padding } : {}),
  });
  diagnostics.push(...layout.diagnostics);

  const adapted = figureToDiagramSpec(normalized.graph, layout);
  diagnostics.push(...adapted.diagnostics);

  return { spec: adapted.spec, diagnostics, graph: normalized.graph, layout };
}

/**
 * 给 DomainComposer.composeProps 用的薄封装：
 * 成功返回 DiagramSpec（作为 props），有 error 返回 undefined。
 */
export function circuitComposeProps(plan: unknown, options: CompileCircuitOptions = {}): Record<string, unknown> | undefined {
  const result = compileCircuitFigure(plan, options);
  if (result.diagnostics.some((d) => d.severity === "error" || d.severity === "blocking")) return undefined;
  return result.spec as unknown as Record<string, unknown>;
}


/**
 * 电路 DomainComposer：composition 的 composeProps 钩子。
 * - 只处理 diagram + FigurePlan；
 * - 不依赖 provider/engine；布局/规则都在本 domain pack。
 */
export const circuitDomainComposer: DomainComposer = {
  id: "circuit",
  version: "1",
  layout: {
    id: "circuit.layout",
    version: "1",
    // 电路示意图是幕内唯一主体：声明尽量填满，由布局放大（相机不承担放大）。
    default: { template: "center", widthBudget: "viewport", contentFit: "fill" },
  },
  composeProps(_beat, componentType, figurePlan?: FigurePlan) {
    if (componentType !== "diagram" || !figurePlan) return undefined;
    return circuitComposeProps(figurePlan);
  },
};



/** 电路讲解策略：非公式步骤使用电路示意图能力。 */
export const circuitDirectionPolicy: DirectionPolicy = {
  id: "circuit.direction",
  version: "1",
  visualCapabilities: ["visual.diagram.circuit"],
  limits: { maxBeatsPerScene: 8, maxScenes: 1 },
};

/** 电路 DomainPack：direction 注入电路能力，composition 用 FigurePlan 出图。 */
export const circuitDomainPack: DomainPack = {
  id: "circuit",
  version: "1",
  direction: circuitDirectionPolicy,
  composition: circuitDomainComposer,
};
