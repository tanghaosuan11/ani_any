import type {
  ConnectorSpec,
  DiagramLabel,
  DiagramSpec,
  Diagnostic,
  FigureGraph,
  SymbolInstance,
} from "@aniany/contracts";
import { LINE_HEIGHT_RATIO, TEXT_TOKEN_SIZE, breakLines, measureText } from "@aniany/core";
import type { FigureLayoutResult } from "@aniany/figures";

/**
 * FigureGraph + LayoutResult → DiagramSpec（schematic 适配器）。只消费 LayoutResult，不 import 布局实现；
 * 布线交给 diagramRecipe，connector 只存 pin 引用。
 */

/** 标注宽过画布这一比例就当成说明文字：点标签只放短名称，长句会压住导线。 */
const NOTE_WIDTH_RATIO = 0.3;
const NOTE_MIN_WIDTH = 96;
/** 画布下方说明行与画布的间距、底部留白。 */
const NOTE_GAP = 14;
const NOTE_PAD = 8;

export interface FigureToSpecOptions {
  /** edge 没写 port 时使用的默认引脚（默认 "n"）。 */
  defaultPin?: string;
}

export interface FigureToSpecResult {
  spec: DiagramSpec;
  diagnostics: Diagnostic[];
}

function error(code: string, message: string, targetRef?: string): Diagnostic {
  return { code, severity: "error", message, ...(targetRef ? { targetRef } : {}) };
}

function warn(code: string, message: string, targetRef?: string): Diagnostic {
  return { code, severity: "warning", message, ...(targetRef ? { targetRef } : {}) };
}

function parseDash(value: string | undefined): number[] | undefined {
  if (!value) return undefined;
  const dash = value
    .split(/[,\s]+/)
    .map(Number)
    .filter((n) => Number.isFinite(n) && n >= 0);
  return dash.length > 0 ? dash : undefined;
}

function connectorStyle(style: Record<string, string> | undefined): ConnectorSpec["style"] {
  if (!style) return undefined;
  const width = style.width !== undefined ? Number(style.width) : undefined;
  const dash = parseDash(style.dash);
  return {
    stroke: style.stroke ?? "line.strong",
    ...(width !== undefined && Number.isFinite(width) && width > 0 ? { width } : {}),
    ...(dash ? { dash } : {}),
  };
}

export function figureToDiagramSpec(
  graph: FigureGraph,
  layout: FigureLayoutResult,
  options: FigureToSpecOptions = {}
): FigureToSpecResult {
  const diagnostics: Diagnostic[] = [];
  const placementById = new Map(layout.nodes.map((n) => [n.id, n]));
  const symbolById = new Map<string, SymbolInstance>();

  for (const node of graph.nodes ?? []) {
    if (!node.symbol) {
      diagnostics.push(error("FIGURE_MISSING_SYMBOL", `node ${node.id} 没有 symbol，无法转成 schematic`, node.id));
      continue;
    }
    const placement = placementById.get(node.id);
    if (!placement) {
      diagnostics.push(error("FIGURE_MISSING_PLACEMENT", `node ${node.id} 没有布局位置`, node.id));
      continue;
    }
    const rotate = placement.rotate ?? (typeof node.data?.rotate === "number" ? node.data.rotate : undefined);
    const scale = placement.scale ?? (typeof node.data?.scale === "number" ? node.data.scale : undefined);
    const symbol: SymbolInstance = {
      id: node.id,
      ref: node.symbol,
      at: placement.at,
      ...(rotate !== undefined ? { rotate } : {}),
      ...(scale !== undefined ? { scale } : {}),
    };
    symbolById.set(node.id, symbol);
  }

  const defaultPin = options.defaultPin ?? "n";
  const viaById = new Map((layout.edges ?? []).map((route) => [route.id, route.via]));
  const connectors: ConnectorSpec[] = [];
  for (const edge of graph.edges ?? []) {
    if (!symbolById.has(edge.from.node)) {
      diagnostics.push(error("FIGURE_UNKNOWN_NODE", `edge ${edge.id} 的起点不存在：${edge.from.node}`, edge.id));
      continue;
    }
    if (!symbolById.has(edge.to.node)) {
      diagnostics.push(error("FIGURE_UNKNOWN_NODE", `edge ${edge.id} 的终点不存在：${edge.to.node}`, edge.id));
      continue;
    }
    if (!edge.from.port) {
      diagnostics.push(warn("FIGURE_DEFAULT_PORT", `edge ${edge.id} 起点没有 port，使用默认 ${defaultPin}`, edge.id));
    }
    if (!edge.to.port) {
      diagnostics.push(warn("FIGURE_DEFAULT_PORT", `edge ${edge.id} 终点没有 port，使用默认 ${defaultPin}`, edge.id));
    }
    const style = connectorStyle(edge.style);
    connectors.push({
      id: edge.id,
      from: { ref: edge.from.node, pin: edge.from.port ?? defaultPin },
      to: { ref: edge.to.node, pin: edge.to.port ?? defaultPin },
      route: edge.kind === "wire" ? "orthogonal" : "straight",
      ...(viaById.get(edge.id)?.length ? { via: viaById.get(edge.id)! } : {}),
      ...(style ? { style } : {}),
      ...(edge.direction === "forward" ? { arrow: "end" as const } : edge.direction === "both" ? { arrow: "both" as const } : {}),
    });
  }

  const laidOutLabels = new Map((layout.labels ?? []).map((label) => [label.id, label]));
  const hasLayoutLabels = layout.labels !== undefined;
  const labels: DiagramLabel[] = [];
  const noteThreshold = Math.max(NOTE_MIN_WIDTH, layout.canvas.width * NOTE_WIDTH_RATIO);
  const noteFontSize = TEXT_TOKEN_SIZE["text.label"]!;
  const noteLineHeight = Math.round(noteFontSize * LINE_HEIGHT_RATIO);
  const notes: string[] = [];
  for (const annotation of graph.annotations ?? []) {
    const target = annotation.target ? placementById.get(annotation.target.node) : undefined;
    if (!target) {
      diagnostics.push(warn("FIGURE_ANNOTATION_NO_TARGET", `annotation ${annotation.id} 没有有效目标，已跳过`, annotation.id));
      continue;
    }
    // 长句放进画布下方的说明带：贴着元件放会横穿导线，读不了。
    if (measureText(annotation.text, { fontSize: noteFontSize }).width > noteThreshold) {
      notes.push(annotation.text);
      continue;
    }
    if (hasLayoutLabels) {
      // 布局给出了 labels：没有坐标 = 布局主动跳过（放不下），不要用固定偏移把它加回来。
      const laidOut = laidOutLabels.get(annotation.id);
      if (!laidOut) continue;
      labels.push({ id: annotation.id, at: laidOut.at, text: annotation.text });
      continue;
    }
    // 兼容旧布局结果（没有 labels）：退化为固定偏移。
    const offset =
      annotation.placement === "below"
        ? { x: 0, y: 28 }
        : annotation.placement === "left"
          ? { x: -48, y: 0 }
          : annotation.placement === "right"
            ? { x: 48, y: 0 }
            : { x: 0, y: -28 };
    labels.push({
      id: annotation.id,
      at: { x: target.at.x + offset.x, y: target.at.y + offset.y },
      text: annotation.text,
    });
  }

  let canvas = layout.canvas;
  if (notes.length > 0) {
    let y = layout.canvas.height + NOTE_GAP;
    notes.forEach((note, index) => {
      const lines = breakLines(note, { fontSize: noteFontSize, maxWidth: layout.canvas.width, keepUnits: true });
      lines.forEach((line, lineIndex) => {
        const width = measureText(line.text, { fontSize: noteFontSize }).width;
        labels.push({
          id: `note-${index}-${lineIndex}`,
          at: { x: Math.round((layout.canvas.width - width) / 2), y: Math.round(y) },
          text: line.text,
        });
        y += noteLineHeight;
      });
    });
    canvas = { width: layout.canvas.width, height: Math.ceil(y + NOTE_PAD) };
  }

  const spec: DiagramSpec = {
    canvas,
    symbols: [...symbolById.values()],
    connectors,
    ...(labels.length > 0 ? { labels } : {}),
  };

  return { spec, diagnostics };
}
