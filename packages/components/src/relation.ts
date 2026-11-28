import {
  RELATION_KINDS,
  factPartOf,
  toRelationKind,
  type ComponentEditorSpec,
  type ConnectorSpec,
  type ContentModel,
  type DiagramLabel,
  type DiagramSpec,
  type FigureGraph,
  type KernelNode,
  type RelationKind,
  type SymbolLibrary,
  type Vec2,
} from "@aniany/contracts";
import { LINE_HEIGHT_RATIO, TEXT_TOKEN_SIZE, measureText } from "@aniany/core";
import { layoutFigure } from "@aniany/figures";
import { diagramEditor, diagramRecipe } from "./diagram";
import { figureToDiagramSpec } from "./figure-spec";
import { strokeNode } from "./symbol-helpers";

/**
 * 关系图组件：entities → 概念方框，relations → 有向箭头；纯确定性，不经过 LLM。
 * 概念框按最长名定宽，关系按类型出样式；有词表时边上写词并在图下画图例。
 */

const BOX_HEIGHT = 60;
/** 概念名两侧留白。 */
const BOX_PADDING = 16;
/** 概念框宽度档位：取能放下最长概念名的最小档；超过最大档时由校验给出警告。 */
const BOX_WIDTHS = [140, 200, 260, 320, 380] as const;
const LABEL_FONT_SIZE = TEXT_TOKEN_SIZE["text.subtitle"]!;
const LABEL_LINE_HEIGHT = Math.round(LABEL_FONT_SIZE * LINE_HEIGHT_RATIO);
const CORNER_RADIUS = 10;
/** 连着这么多条关系的概念算中心概念（用强调框）。 */
const HUB_DEGREE = 3;

/** 关系类型 → 连线样式；other 不设样式。 */
const RELATION_STYLE: Record<RelationKind, { style?: Record<string, string>; direction: "forward" | "both" }> = {
  causes: { style: { stroke: "line.strong", width: "2.5" }, direction: "forward" },
  transforms: { style: { stroke: "accent.primary", width: "2" }, direction: "forward" },
  sequence: { style: { stroke: "line.strong", width: "2" }, direction: "forward" },
  contains: { style: { stroke: "line.primary", width: "2", dash: "8 5" }, direction: "forward" },
  depends: { style: { stroke: "line.primary", width: "2", dash: "3 5" }, direction: "forward" },
  contrasts: { style: { stroke: "accent.highlight", width: "2", dash: "8 5" }, direction: "both" },
  other: { direction: "forward" },
};

function surfaceNode(d: string, fill: string, gradient: string): KernelNode {
  return {
    kind: "leaf",
    shape: { kind: "path", d },
    paint: [
      { kind: "fill", token: fill },
      { kind: "gradient", token: gradient },
      { kind: "shadow", token: "shadow.soft" },
    ],
  };
}

/** 连线样式（示意图连线合同的形态），图例样例与连线同源。 */
function connectorStyleOf(kind: RelationKind): ConnectorSpec["style"] {
  const style = RELATION_STYLE[kind].style;
  if (!style) return undefined;
  return {
    stroke: style.stroke!,
    ...(style.width ? { width: Number(style.width) } : {}),
    ...(style.dash ? { dash: style.dash.split(" ").map(Number) } : {}),
  };
}

function roundedBox(hw: number, hh: number, r: number): string {
  return [
    `M${-hw + r} ${-hh} H${hw - r} A${r} ${r} 0 0 1 ${hw} ${-hh + r}`,
    `V${hh - r} A${r} ${r} 0 0 1 ${hw - r} ${hh}`,
    `H${-hw + r} A${r} ${r} 0 0 1 ${-hw} ${hh - r}`,
    `V${-hh + r} A${r} ${r} 0 0 1 ${-hw + r} ${-hh} Z`,
  ].join(" ");
}

function conceptSymbol(id: string, width: number, hub = false): SymbolLibrary[string] {
  const hw = width / 2;
  const hh = BOX_HEIGHT / 2;
  const box = roundedBox(hw, hh, CORNER_RADIUS);
  return {
    id,
    bounds: { x: -hw, y: -hh, width, height: BOX_HEIGHT },
    pins: { w: { x: -hw, y: 0 }, e: { x: hw, y: 0 }, n: { x: 0, y: -hh }, s: { x: 0, y: hh } },
    // 填充带渐变与轻阴影（主题没给渐变时退回纯色 fill）。
    draw: (): KernelNode[] =>
      hub
        ? [surfaceNode(box, "accent.primarySoft", "gradient.primarySoft"), strokeNode(box, "accent.primary", 2.5)]
        : [surfaceNode(box, "fill.soft", "gradient.surface"), strokeNode(box)],
  };
}

/** 图例样例线的端点：不画任何东西，只提供一个引脚。 */
const LEGEND_ANCHOR: SymbolLibrary[string] = {
  id: "legend-anchor",
  bounds: { x: 0, y: 0, width: 0, height: 0 },
  pins: { c: { x: 0, y: 0 } },
  draw: () => [],
};

/** 概念方框符号（四向引脚）；concept 为旧数据保留的 140 宽默认框，concept-hub-* 为中心概念。 */
export const relationSymbols: SymbolLibrary = {
  "legend-anchor": LEGEND_ANCHOR,
  concept: conceptSymbol("concept", 140),
  ...Object.fromEntries(BOX_WIDTHS.map((width) => [`concept-${width}`, conceptSymbol(`concept-${width}`, width)])),
  ...Object.fromEntries(BOX_WIDTHS.map((width) => [`concept-hub-${width}`, conceptSymbol(`concept-hub-${width}`, width, true)])),
};

/**
 * 错开出线口：同一个符号同一个引脚上的连线端，按另一头（第一个 / 最后一个途经点，或对端引脚）沿该边的位置排序，
 * 沿边均匀分开（中间对齐引脚、两端留出圆角）。只有一条线时不动。
 */
function spreadPorts(spec: DiagramSpec, connectors: ConnectorSpec[]): ConnectorSpec[] {
  const instanceById = new Map(spec.symbols.map((instance) => [instance.id, instance]));
  const pinOf = (end: ConnectorSpec["from"]): Vec2 | undefined => {
    const instance = instanceById.get(end.ref);
    const pin = instance ? relationSymbols[instance.ref]?.pins[end.pin] : undefined;
    return instance && pin ? { x: instance.at.x + pin.x, y: instance.at.y + pin.y } : undefined;
  };
  type End = { index: number; side: "from" | "to"; toward: Vec2 };
  const groups = new Map<string, End[]>();
  connectors.forEach((c, index) => {
    const fromTo = pinOf(c.to);
    const toFrom = pinOf(c.from);
    const via = c.via ?? [];
    const ends: Array<[ConnectorSpec["from"], "from" | "to", Vec2 | undefined]> = [
      [c.from, "from", via[0] ?? fromTo],
      [c.to, "to", via[via.length - 1] ?? toFrom],
    ];
    for (const [end, side, toward] of ends) {
      if (!toward) continue;
      const key = `${end.ref}#${end.pin}`;
      (groups.get(key) ?? groups.set(key, []).get(key)!).push({ index, side, toward });
    }
  });
  const result = connectors.map((c) => ({ ...c, from: { ...c.from }, to: { ...c.to } }));
  for (const [key, ends] of groups) {
    if (ends.length < 2) continue;
    const [ref, pin] = key.split("#") as [string, string];
    const def = relationSymbols[instanceById.get(ref)!.ref]!;
    const vertical = pin === "e" || pin === "w";
    const span = (vertical ? def.bounds.height : def.bounds.width) - CORNER_RADIUS * 2 - 4;
    const step = Math.min(PORT_STEP, span / (ends.length - 1));
    const sorted = [...ends].sort((a, b) => (vertical ? a.toward.y - b.toward.y : a.toward.x - b.toward.x) || a.index - b.index);
    sorted.forEach((end, i) => {
      const offset = (i - (sorted.length - 1) / 2) * step;
      result[end.index]![end.side].shift = vertical ? { x: 0, y: offset } : { x: offset, y: 0 };
    });
  }
  return result;
}

function longestSegment(points: readonly Vec2[]): [Vec2, Vec2] {
  let best: [Vec2, Vec2] = [points[0]!, points[points.length - 1]!];
  if (points.length <= 2) return best;
  let length = -1;
  for (let i = 0; i + 1 < points.length; i += 1) {
    const d = Math.hypot(points[i + 1]!.x - points[i]!.x, points[i + 1]!.y - points[i]!.y);
    if (d > length) {
      length = d;
      best = [points[i]!, points[i + 1]!];
    }
  }
  return best;
}

/** 按两端相对位置选端口：横向为主走左右，纵向为主走上下。 */
function facingPins(from: Vec2, to: Vec2): { from: string; to: string } {
  const dx = to.x - from.x;
  const dy = to.y - from.y;
  if (Math.abs(dx) >= Math.abs(dy)) return dx >= 0 ? { from: "e", to: "w" } : { from: "w", to: "e" };
  return dy >= 0 ? { from: "s", to: "n" } : { from: "n", to: "s" };
}

function relationResolver(symbolId: string) {
  const def = relationSymbols[symbolId];
  if (!def) return undefined;
  return { bounds: def.bounds, pins: def.pins, ...(def.pivot ? { pivot: def.pivot } : {}) };
}

export interface RelationDiagramOptions {
  /** 关系类型 → 词（导演给出）；不给时不写边上词、不画图例。 */
  relationLabels?: Partial<Record<string, string>>;
  /** 分层方向：vertical 让小图在下方横排、卡片变宽；缺省 horizontal。 */
  direction?: "horizontal" | "vertical";
}

/** 边上词离连线的距离；图例的样例线长、行高与间距；分层布局的默认层间距。 */
const EDGE_WORD_GAP = 4;
/** 关系图的层间距：给曲线拐弯留空间（列间缝太窄时弯会挤在一起）。 */
const RANK_GAP = 72;
/** 同一侧多条线错开出线口：相邻出线口的最大间距；两端各留出圆角的位置。 */
const PORT_STEP = 14;
/** 为边上词加大层间距的上限：词再长也不把图撑得过宽（放不下的词只靠图例）。 */
const MAX_RANK_GAP = 120;
const LEGEND_SAMPLE = 36;
const LEGEND_GAP = 12;
const LEGEND_ITEM_GAP = 28;
const LEGEND_PADDING = 32;

/** 关系图需要的事实：概念与概念间关系（ContentModel 的子集，整份 ContentModel 也可以直接传）。 */
export type RelationFacts = Pick<ContentModel, "entities" | "relations">;

/** 概念 + 关系 → DiagramSpec；没有可画的关系时返回 undefined（调用方回退文本）。 */
export function buildRelationDiagram(facts: RelationFacts, options: RelationDiagramOptions = {}): DiagramSpec | undefined {
  const edges = (facts.relations ?? []).filter((relation) => relation.fromRef && relation.toRef);
  if (edges.length === 0) return undefined;

  const nodeIds = [...new Set(edges.flatMap((relation) => [relation.fromRef!, relation.toRef!]))];
  if (nodeIds.length < 2) return undefined;

  const labelById = new Map(facts.entities.map((entity) => [entity.id, entity.label ?? entity.id]));
  const textOf = (id: string) => labelById.get(id) ?? id;
  const widthOf = (text: string) => measureText(text, { fontSize: LABEL_FONT_SIZE }).width;
  const need = Math.max(...nodeIds.map((id) => widthOf(textOf(id)))) + BOX_PADDING * 2;
  const boxWidth = BOX_WIDTHS.find((width) => width >= need) ?? BOX_WIDTHS[BOX_WIDTHS.length - 1];
  const degree = new Map<string, number>();
  for (const relation of edges) for (const id of [relation.fromRef!, relation.toRef!]) degree.set(id, (degree.get(id) ?? 0) + 1);
  const symbolOf = (id: string) => ((degree.get(id) ?? 0) >= HUB_DEGREE ? `concept-hub-${boxWidth}` : `concept-${boxWidth}`);

  const graph: FigureGraph = {
    schemaVersion: "figure-graph/1",
    domain: "general",
    archetype: "schematic",
    nodes: nodeIds.map((id) => ({ id, kind: "concept", symbol: symbolOf(id), ports: ["w", "e", "n", "s"] })),
    edges: edges.map((relation, index) => {
      const look = RELATION_STYLE[toRelationKind(relation.kind)];
      return {
        id: relation.id || `edge-${index}`,
        from: { node: relation.fromRef!, port: "e" },
        to: { node: relation.toRef!, port: "w" },
        kind: "relation",
        direction: look.direction,
        ...(look.style ? { style: look.style } : {}),
      };
    }),
    layoutHints: { mode: "rank", direction: options.direction ?? "horizontal" },
  };

  // 有边上词时再加大层间距，让横向的关系线之间放得下最长的词。
  const words = options.relationLabels ?? {};
  const longestWord = Math.max(0, ...edges.map((relation) => words[toRelationKind(relation.kind)]).filter((w): w is string => !!w).map(widthOf));
  const mainGap = Math.min(MAX_RANK_GAP, Math.max(RANK_GAP, longestWord > 0 ? Math.ceil(longestWord + EDGE_WORD_GAP * 6) : 0));
  const layout = layoutFigure(graph, { mode: "rank", symbols: relationResolver, padding: 32, mainGap });
  if (layout.nodes.length === 0) return undefined;

  // 布局不看端口；摆好位置后再按相对位置选端口（反向、同列的关系不再绕到对侧）。
  // 跨层的长边有途经点：起点朝第一个途经点、终点朝最后一个途经点。
  const at = new Map(layout.nodes.map((n) => [n.id, n.at]));
  const viaOf = new Map((layout.edges ?? []).map((route) => [route.id, route.via]));
  const routed: FigureGraph = {
    ...graph,
    edges: (graph.edges ?? []).map((edge) => {
      const a = at.get(edge.from.node);
      const b = at.get(edge.to.node);
      if (!a || !b) return edge;
      const via = viaOf.get(edge.id) ?? [];
      const from = facingPins(a, via[0] ?? b).from;
      const to = facingPins(via[via.length - 1] ?? a, b).to;
      return { ...edge, from: { ...edge.from, port: from }, to: { ...edge.to, port: to } };
    }),
  };
  const converted = figureToDiagramSpec(routed, layout, { defaultPin: "e" }).spec;
  // 所有关系线统一画平滑曲线；同一侧的多条线错开出线口。
  const spec: DiagramSpec = { ...converted, connectors: spreadPorts(converted, (converted.connectors ?? []).map((c) => ({ ...c, route: "curve" as const }))) };
  // 概念名居中写在框内（符号以中心为原点摆放）。
  const labels = spec.symbols.map((instance) => {
    const text = textOf(instance.id);
    return {
      id: `label-${instance.id}`,
      at: { x: instance.at.x - widthOf(text) / 2, y: instance.at.y - LABEL_LINE_HEIGHT / 2 },
      text,
      inside: instance.id,
    };
  });
  // 边上词：沿两端引脚连线的中点，横向连线写在线上方，纵向连线写在线右侧；放不下时只靠图例。
  const kindOf = new Map(edges.map((relation, index) => [relation.id || `edge-${index}`, toRelationKind(relation.kind)]));
  const instanceById = new Map(spec.symbols.map((instance) => [instance.id, instance]));
  const pinAt = (end: ConnectorSpec["from"]): Vec2 | undefined => {
    const instance = instanceById.get(end.ref);
    const pin = instance ? relationSymbols[instance.ref]?.pins[end.pin] : undefined;
    return instance && pin ? { x: instance.at.x + pin.x + (end.shift?.x ?? 0), y: instance.at.y + pin.y + (end.shift?.y ?? 0) } : undefined;
  };
  const edgeWords = new Map<string, DiagramLabel>();
  // 有图例时，同一类关系只在第一条能放下的线上标一次，避免重复；其余靠图例。
  const hasLegend = [...new Set(kindOf.values())].some((kind) => words[kind] !== undefined);
  const labeledWords = new Set<string>();
  for (const connector of spec.connectors ?? []) {
    const kind = kindOf.get(connector.id) ?? "other";
    const word = words[kind];
    const ends = [pinAt(connector.from), ...(connector.via ?? []), pinAt(connector.to)];
    if (!word || (hasLegend && labeledWords.has(word)) || ends.some((point) => !point)) continue;
    // 有途经点时写在最长的一段上（通常是穿过中间层的通道），否则写在两端连线上。
    const [a, b] = longestSegment(ends as Vec2[]);
    const mid = { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
    const horizontal = Math.abs(b.x - a.x) >= Math.abs(b.y - a.y);
    // 两框之间放不下这个词就不写在边上（不压住概念框），线型的含义由图例说明。
    const room = horizontal ? Math.abs(b.x - a.x) - widthOf(word) : Math.abs(b.y - a.y) - LABEL_LINE_HEIGHT;
    if (room < EDGE_WORD_GAP * 4) continue;
    const at = horizontal
      ? { x: mid.x - widthOf(word) / 2, y: mid.y - LABEL_LINE_HEIGHT - EDGE_WORD_GAP }
      : { x: mid.x + EDGE_WORD_GAP * 2, y: mid.y - LABEL_LINE_HEIGHT / 2 };
    edgeWords.set(connector.id, { id: `word-${connector.id}`, at, text: word });
    if (hasLegend) labeledWords.add(word);
  }

  // 部件按事实命名：概念 = 框 + 名称，关系 = 连线（含箭头）与边上词，关系依赖两端的概念。
  // 声明顺序即阅读顺序：概念按版面从左到右、从上到下（顺着箭头方向）。
  const reading = [...spec.symbols].sort((a, b) => a.at.x - b.at.x || a.at.y - b.at.y);
  const parts = [
    // 概念从框中心弹出，关系沿连线画出（箭头最后出现）。
    ...reading.map((instance) => ({
      name: factPartOf("entity", instance.id),
      members: [instance.id, `label-${instance.id}`],
      enter: "pop" as const,
      origin: { x: instance.at.x, y: instance.at.y },
    })),
    ...(spec.connectors ?? []).map((connector) => ({
      name: factPartOf("relation", connector.id),
      members: [connector.id, ...(edgeWords.has(connector.id) ? [edgeWords.get(connector.id)!.id] : [])],
      dependsOn: [factPartOf("entity", connector.from.ref), factPartOf("entity", connector.to.ref)],
      enter: "draw" as const,
    })),
  ];
  const legend = legendOf(new Set(kindOf.values()), words, spec.canvas, widthOf);
  return {
    ...spec,
    canvas: legend ? { width: spec.canvas.width, height: legend.bottom } : spec.canvas,
    symbols: [...spec.symbols, ...(legend?.symbols ?? [])],
    connectors: [...(spec.connectors ?? []), ...(legend?.connectors ?? [])],
    labels: [...labels, ...edgeWords.values(), ...(legend?.labels ?? [])],
    parts,
  };
}

/**
 * 图例：本图出现过、且词表有词的关系类型，各一项「样例线 + 词」，排在图下方，一行放不下就换行。
 * 样例线是两个不可见端点之间的连线，样式与连线相同。图例不分部件，随整张图出现。
 */
function legendOf(
  present: ReadonlySet<RelationKind>,
  words: Partial<Record<string, string>>,
  canvas: { width: number; height: number },
  widthOf: (text: string) => number
): { symbols: DiagramSpec["symbols"]; connectors: ConnectorSpec[]; labels: DiagramLabel[]; bottom: number } | undefined {
  const kinds = RELATION_KINDS.filter((kind) => present.has(kind) && words[kind]);
  if (kinds.length === 0) return undefined;
  const symbols: DiagramSpec["symbols"] = [];
  const connectors: ConnectorSpec[] = [];
  const labels: DiagramLabel[] = [];
  let x = LEGEND_PADDING;
  let top = canvas.height + LEGEND_GAP;
  for (const kind of kinds) {
    const word = words[kind]!;
    const span = LEGEND_SAMPLE + EDGE_WORD_GAP * 2 + widthOf(word);
    if (x > LEGEND_PADDING && x + span > canvas.width - LEGEND_PADDING) {
      x = LEGEND_PADDING;
      top += LABEL_LINE_HEIGHT + LEGEND_GAP;
    }
    const y = top + LABEL_LINE_HEIGHT / 2;
    const from = `legend-${kind}-from`;
    const to = `legend-${kind}-to`;
    symbols.push({ id: from, ref: "legend-anchor", at: { x, y } }, { id: to, ref: "legend-anchor", at: { x: x + LEGEND_SAMPLE, y } });
    const style = connectorStyleOf(kind);
    connectors.push({
      id: `legend-${kind}`,
      from: { ref: from, pin: "c" },
      to: { ref: to, pin: "c" },
      route: "straight",
      arrow: RELATION_STYLE[kind].direction === "both" ? "both" : "end",
      ...(style ? { style } : {}),
    });
    labels.push({ id: `legend-word-${kind}`, at: { x: x + LEGEND_SAMPLE + EDGE_WORD_GAP * 2, y: top }, text: word });
    x += span + LEGEND_ITEM_GAP;
  }
  return { symbols, connectors, labels, bottom: top + LABEL_LINE_HEIGHT + LEGEND_GAP };
}

const relationEditorSpec: DiagramSpec = {
  canvas: { width: 760, height: 116 },
  symbols: [
    { id: "a", ref: "concept-140", at: { x: 102, y: 58 } },
    { id: "b", ref: "concept-140", at: { x: 314, y: 58 } },
  ],
  connectors: [
    {
      id: "r1",
      from: { ref: "a", pin: "e" },
      to: { ref: "b", pin: "w" },
      route: "curve",
      style: { stroke: "line.strong", width: 2.5 },
      arrow: "end",
    },
  ],
  labels: [
    { id: "label-a", at: { x: 96.5, y: 45.5 }, text: "A", inside: "a" },
    { id: "label-b", at: { x: 308.5, y: 45.5 }, text: "B", inside: "b" },
  ],
  parts: [
    { name: "e-a", members: ["a", "label-a"], enter: "pop", origin: { x: 102, y: 58 } },
    { name: "e-b", members: ["b", "label-b"], enter: "pop", origin: { x: 314, y: 58 } },
    { name: "r-r1", members: ["r1"], dependsOn: ["e-a", "e-b"], enter: "draw" },
  ],
};

const relationEditor: ComponentEditorSpec = diagramEditor(relationEditorSpec, "editor.relation.title");

/** 通用关系图组件（implements visual.diagram.relation）。 */
export function relationDiagramRecipe(options: { type?: string } = {}) {
  return diagramRecipe({
    type: options.type ?? "diagram",
    implements: ["visual.diagram.relation"],
    library: relationSymbols,
    editor: relationEditor,
  });
}
