import type { Diagnostic, Node, Rect, Scene, SceneLayoutRule } from "@aniany/contracts";
import { CONTENT_RATIO, LINE_CHARS_MAX, SPACING, TYPE_SCALE, canvasScale, safeAreaInsets, type Insets } from "@aniany/core";
import { boardStrategy } from "./layout-board";
import { centerStrategy, lectureStrategy } from "./layout-center";
import { derivationStrategy } from "./layout-derivation";
import { flowStrategy, gridStrategy } from "./layout-flow";
import { compareStrategy, tableStrategy, timelineStrategy } from "./layout-arrange";
import { readRegion } from "./layout-shared";
import type { Measurer, Size } from "./measure";

export { readWidthBudget } from "./layout-shared";

/**
 * 确定性编译的内部模块：layout。模板 → 布局策略 → PlacedNode[] + 画布 + 中立信号（accumulate）；
 * 下游只吃 rect 与中立信号，不感知模板。依附节点不进模板，模板排完后按宿主的部件位置框统一定位。
 */

export interface PlacedNode {
  id: string;
  x: number;
  y: number;
  width: number;
  height: number;
  /** 内容缩放（lecture 单内容节点放大填满内容带）；缺省 1。width/height 已含缩放。 */
  scale?: number;
}

export interface LayoutResult {
  nodes: PlacedNode[];
  diagnostics: Diagnostic[];
  /** 解析后的画布尺寸（含按内容自动推导）。供 compile / 相机使用。 */
  canvas: { width: number; height: number };
  /** 显示策略：true = 累积显示（flow/grid）。供 timeline / 相机消费（中立信号）。 */
  accumulate: boolean;
  /** 整幕常驻、不参与原地替换的节点（如标题带）。供 timeline 消费（中立信号）。 */
  pinned: string[];
  /** 只在所属分镜显示的节点（依附在非常驻宿主上的节点）。供 timeline 消费（中立信号）。 */
  transient: string[];
  /** 描边出现：节点 → 描边总长（组件测量给出）。供 timeline 消费（中立信号）。 */
  drawOn: Record<string, number>;
  /** 依附节点的目标位置框（相对节点左上角，已缩放）；展开时交给组件，与测量同源。 */
  nodeTargets: Record<string, Rect[]>;
  /** 浮层节点（region=overlay）：只在所属分镜显示。供 timeline 消费（中立信号）。 */
  overlays: string[];
  /** 不压暗底层的浮层（overlayDim=false）：角落辅助面板。供 timeline 消费（中立信号）。 */
  nonModalOverlays: string[];
  /** 累积显示时，新内容出现后让之前的内容变淡（推导板书）。供 timeline 消费（中立信号）。 */
  dimHistory: boolean;
  /** 分页：这些节点开启新的一页（出现时上一页内容翻走）。供 timeline 消费（中立信号）。 */
  pageStarts: string[];
  /** 本幕测量时的换行宽度（基准单位 px）：一屏安全区宽度 ÷ 屏幕比例；展开时组件用同一值断行。 */
  wrapWidth: number;
  /** 策略按节点改用的换行宽度（如 board 两栏各自的栏宽）；展开时优先于 wrapWidth。 */
  nodeWrapWidths: Record<string, number>;
}

export const DEFAULT_CANVAS_WIDTH = 800;
export const DEFAULT_CANVAS_HEIGHT = 600;

export type LayoutTemplate = SceneLayoutRule["template"];

/** 布局策略执行上下文（已解析的尺寸/间距/安全区）。 */
export interface LayoutContext {
  /** 全局兜底画布。 */
  base: { width: number; height: number };
  /** 视口（相机取景框）。 */
  viewport: { width: number; height: number };
  /** 显式画布（`scene.layout.canvas`），优先于 base。 */
  explicit?: { width: number; height: number };
  gap: number;
  padding: number;
  /** 安全区/内边距：启用 safeArea 时按画布比例，否则四边 = padding。 */
  inset: Insets;
  /** 屏幕比例：视口相对基准画布（间距、角落控件按它放大，与画布大小无关）。 */
  screenScale: number;
  /** 讲解内容比例 = 屏幕比例 × 设备的讲解内容比例：所有模板的内容放大上限都取它，同一节课字号一致。 */
  contentScale: number;
  /** 按指定换行宽度重新测量节点（策略需要按分栏宽度换行时使用；结果须随 wrapWidths 一并返回）。 */
  measure(nodeId: string, maxWidth: number): Size;
}

/** 可插拔布局策略：输入 scene + 已测量尺寸 + 上下文，输出 placements 与画布。 */
export interface LayoutStrategy {
  id: string;
  /** 是否累积显示（flow/grid/derivation = true）。 */
  accumulate: boolean;
  /** 累积时是否让旧内容变淡（derivation = true）。缺省 false。 */
  dimHistory?: boolean;
  layout(
    scene: Scene,
    sizes: Map<string, Size>,
    ctx: LayoutContext
  ): { nodes: PlacedNode[]; canvas: { width: number; height: number }; pageStarts?: string[]; wrapWidths?: Record<string, number> };
}

export interface LayoutOptions {
  canvasWidth?: number;
  canvasHeight?: number;
  /** 视口尺寸（相机取景框）。用于 widthBudget "viewport"/"wide" 与自动画布下限。缺省 = 全局画布。 */
  viewport?: { width: number; height: number };
  gap?: number;
  padding?: number;
  /** center/lecture：内容放进安全区（留出标题/字幕带）。默认 false。 */
  safeArea?: boolean;
  /** 讲解内容相对屏幕比例（设备配置，CompileSettings.contentRatio）；缺省 CONTENT_RATIO。 */
  contentRatio?: number;
  /** 覆盖默认策略（换算法/测试注入）。缺省按 template 从注册表取。 */
  strategy?: LayoutStrategy;
}

const GAP = SPACING.xl;
const PADDING = SPACING.xxl;
/** 读取模板；`stack`/缺省/未知 → `center`（保持既有居中行为）。 */
export function readTemplate(scene: Scene): LayoutTemplate {
  const template = (scene.layout as Record<string, unknown>).template;
  return template === "flow" || template === "grid" || template === "lecture" || template === "derivation" || template === "board" ||
    template === "compare" || template === "table" || template === "timeline"
    ? template
    : "center";
}

/** 读取显式画布（`scene.layout.canvas`）；非法/缺省 → undefined。 */
export function readExplicitCanvas(scene: Scene): { width: number; height: number } | undefined {
  const canvas = (scene.layout as Record<string, unknown>).canvas;
  if (canvas && typeof canvas === "object") {
    const o = canvas as Record<string, unknown>;
    if (typeof o.width === "number" && typeof o.height === "number" && o.width > 0 && o.height > 0) {
      return { width: o.width, height: o.height };
    }
  }
  return undefined;
}

export function layoutScene(scene: Scene, measurer: Measurer, options: LayoutOptions = {}): LayoutResult {
  const requested = {
    width: options.canvasWidth ?? DEFAULT_CANVAS_WIDTH,
    height: options.canvasHeight ?? DEFAULT_CANVAS_HEIGHT,
  };
  const viewport = options.viewport ?? requested;
  // 画布不小于视口：一屏放得下的幕，尺寸适配全部由布局完成，相机只负责取景（不为放大而缩放）。
  const atLeastViewport = (c: { width: number; height: number }) => ({
    width: Math.max(c.width, viewport.width),
    height: Math.max(c.height, viewport.height),
  });
  const base = atLeastViewport(requested);
  const gap = options.gap ?? GAP;
  const padding = options.padding ?? PADDING;
  const declared = readExplicitCanvas(scene);
  const explicit = declared ? atLeastViewport(declared) : undefined;

  const template = readTemplate(scene);
  const strategy = options.strategy ?? layoutStrategies[template] ?? layoutStrategies.center;
  const insetCanvas = explicit ?? base;
  const inset: Insets = options.safeArea
    ? safeAreaInsets(insetCanvas)
    : { top: padding, right: padding, bottom: padding, left: padding };

  const screenScale = canvasScale(viewport);
  const contentScale = screenScale * (options.contentRatio ?? CONTENT_RATIO);
  // 换行宽度：一屏（视口，而非可能更大的画布）安全区宽度按讲解内容比例换算回基准单位，放大后恰好不超出安全区。
  // 再用 LINE_CHARS_MAX 封顶：行长是设计规则，不随视口宽度无限变长。
  const screenInset = options.safeArea ? safeAreaInsets(viewport) : { left: padding, right: padding };
  const availableWidth = Math.max(0, (viewport.width - screenInset.left - screenInset.right) / Math.max(1, contentScale));
  const wrapWidth = Math.min(availableWidth, LINE_CHARS_MAX * TYPE_SCALE.body);
  // 依附节点与浮层不交给模板：模板只排「自己摆放」的节点。
  const attached = scene.nodes.filter((node) => node.layoutIntent?.attach !== undefined);
  const overlays = scene.nodes.filter((node) => node.layoutIntent?.attach === undefined && node.layoutIntent?.region === "overlay");
  const selfPlaced = scene.nodes.filter((node) => node.layoutIntent?.attach === undefined && node.layoutIntent?.region !== "overlay");
  const laidScene = selfPlaced.length < scene.nodes.length ? { ...scene, nodes: selfPlaced } : scene;
  const sizes = new Map<string, Size>();
  for (const node of laidScene.nodes) sizes.set(node.id, measurer.measure(node, { maxWidth: wrapWidth }));
  const nodeById = new Map(scene.nodes.map((node) => [node.id, node]));
  const measure = (nodeId: string, maxWidth: number): Size => measurer.measure(nodeById.get(nodeId)!, { maxWidth });

  const strategyResult = strategy.layout(laidScene, sizes, { base, viewport, explicit, gap, padding, inset, screenScale, contentScale, measure });
  const { canvas, pageStarts = [], wrapWidths = {} } = strategyResult;
  const pinned = laidScene.nodes.filter((node) => readRegion(node) !== "content").map((node) => node.id);
  const attachment = placeAttached(attached, strategyResult.nodes, pinned, (hostId) => measure(hostId, wrapWidths[hostId] ?? wrapWidth), measurer);
  const overlayNodes = overlays.map((node) =>
    placeOverlay(
      node.id,
      measurer.measure(node, { maxWidth: wrapWidth }),
      viewport,
      options.safeArea === true ? safeAreaInsets(viewport) : { top: padding, right: padding, bottom: padding, left: padding },
      contentScale,
      unionOf([...strategyResult.nodes, ...attachment.nodes]),
      {
        ...(node.layoutIntent?.overlaySlot ? { slot: node.layoutIntent.overlaySlot } : {}),
        ...(node.layoutIntent?.overlayScale !== undefined ? { scale: node.layoutIntent.overlayScale } : {}),
      }
    )
  );
  const nonModalOverlays = overlays.filter((node) => node.layoutIntent?.overlayDim === false).map((node) => node.id);
  const nodes = [...strategyResult.nodes, ...attachment.nodes, ...overlayNodes];

  // 越界检测（按解析后的画布）。
  const diagnostics: Diagnostic[] = [...attachment.diagnostics];
  for (const placed of nodes) {
    if (placed.x < 0 || placed.x + placed.width > canvas.width || placed.y < 0 || placed.y + placed.height > canvas.height) {
      diagnostics.push({
        code: "COMPILE_LAYOUT",
        severity: "error",
        message: `节点 ${placed.id} 越界（${placed.width}x${placed.height} @ ${placed.x},${placed.y}，画布 ${canvas.width}x${canvas.height}）`,
        targetRef: placed.id,
      });
    }
  }

  return {
    nodes,
    diagnostics,
    canvas,
    accumulate: scene.layout.replace === true ? false : strategy.accumulate,
    pinned: [...pinned, ...attachment.pinned],
    transient: [...attachment.transient, ...overlays.map((node) => node.id)],
    drawOn: attachment.drawOn,
    nodeTargets: attachment.targets,
    overlays: overlays.map((node) => node.id),
    nonModalOverlays,
    dimHistory: strategy.dimHistory ?? false,
    pageStarts,
    wrapWidth,
    nodeWrapWidths: wrapWidths,
  };
}

/** 浮层最多占一屏安全区（字幕带之上）的比例；放大上限为讲解内容比例（浮层里的字不比原题大，见 placeOverlay）。 */
const OVERLAY_FILL = 0.75;

/** 已摆放内容的外接框；没有内容时返回 undefined。 */
function unionOf(nodes: PlacedNode[]): Rect | undefined {
  if (nodes.length === 0) return undefined;
  let x0 = Infinity;
  let y0 = Infinity;
  let x1 = -Infinity;
  let y1 = -Infinity;
  for (const node of nodes) {
    x0 = Math.min(x0, node.x);
    y0 = Math.min(y0, node.y);
    x1 = Math.max(x1, node.x + node.width);
    y1 = Math.max(y1, node.y + node.height);
  }
  return { x: x0, y: y0, width: x1 - x0, height: y1 - y0 };
}

/**
 * 浮层定位：一屏安全区内居中，按能放下的最大比例缩放，但不超过讲解内容比例。
 * 居中位置压到已摆放内容上时，下移到内容下方；下方放不下就保持居中（越界由调用方诊断）。
 */
function placeOverlay(
  id: string,
  size: Size,
  viewport: { width: number; height: number },
  inset: Insets,
  contentScale: number,
  avoid?: Rect,
  options: { slot?: "center" | "bottom-left" | "bottom-right"; scale?: number } = {}
): PlacedNode {
  const boxW = Math.max(0, viewport.width - inset.left - inset.right) * OVERLAY_FILL;
  const boxH = Math.max(0, viewport.height - inset.top - inset.bottom) * OVERLAY_FILL;
  const fit = size.width > 0 && size.height > 0 ? Math.min(boxW / size.width, boxH / size.height) : contentScale;
  const scale = Math.min(fit, contentScale) * (options.scale ?? 1);
  const width = Math.round(size.width * scale);
  const height = Math.round(size.height * scale);
  const slot = options.slot ?? "center";
  if (slot === "bottom-left" || slot === "bottom-right") {
    const x = slot === "bottom-left" ? inset.left : viewport.width - inset.right - width;
    const y = viewport.height - inset.bottom - height;
    return { id, x: Math.max(0, Math.round(x)), y: Math.max(0, Math.round(y)), width, height, ...(scale !== 1 ? { scale } : {}) };
  }
  const x = Math.round(inset.left + (viewport.width - inset.left - inset.right - width) / 2);
  const centered = Math.round(inset.top + (viewport.height - inset.top - inset.bottom - height) / 2);
  const gap = Math.round(contentScale * GAP);
  const collides = avoid && centered < avoid.y + avoid.height && centered + height > avoid.y && x < avoid.x + avoid.width && x + width > avoid.x;
  const below = avoid ? Math.round(avoid.y + avoid.height + gap) : 0;
  const y = collides && below + height <= viewport.height - inset.bottom ? below : centered;
  return { id, x, y, width, height, ...(scale !== 1 ? { scale } : {}) };
}

/**
 * 依附节点定位：宿主子部件的位置框（宿主测量给出，按宿主的放置位置与缩放换算到画布）→
 * 依附节点放在这些框的左上角，框换算成相对本节点的坐标交给组件测量 / 展开。
 * 宿主常驻 → 依附节点常驻（标注一路累积）；否则只在所属分镜显示。找不到宿主或子部件时给出警告、不画。
 */
function placeAttached(
  attached: Node[],
  placed: PlacedNode[],
  pinnedHosts: readonly string[],
  measureHost: (hostId: string) => Size,
  measurer: Measurer
): { nodes: PlacedNode[]; pinned: string[]; transient: string[]; drawOn: Record<string, number>; targets: Record<string, Rect[]>; diagnostics: Diagnostic[] } {
  const result = { nodes: [] as PlacedNode[], pinned: [] as string[], transient: [] as string[], drawOn: {} as Record<string, number>, targets: {} as Record<string, Rect[]>, diagnostics: [] as Diagnostic[] };
  const placedById = new Map(placed.map((node) => [node.id, node]));
  const hostParts = new Map<string, Record<string, Rect[]> | undefined>();
  for (const node of attached) {
    const { node: hostId, part } = node.layoutIntent!.attach!;
    const host = placedById.get(hostId);
    if (host && !hostParts.has(hostId)) hostParts.set(hostId, measureHost(hostId).parts);
    const rects = host ? hostParts.get(hostId)?.[part] ?? [] : [];
    (pinnedHosts.includes(hostId) ? result.pinned : result.transient).push(node.id);
    if (!host || rects.length === 0) {
      result.diagnostics.push({
        code: "COMPILE_ATTACH_TARGET",
        severity: "warning",
        message: `依附节点 ${node.id} 找不到宿主 ${hostId} 的子部件 ${part}，不绘制`,
        targetRef: node.id,
      });
      result.nodes.push({ id: node.id, x: host?.x ?? 0, y: host?.y ?? 0, width: 0, height: 0 });
      result.targets[node.id] = [];
      continue;
    }
    const s = host.scale ?? 1;
    const onCanvas = rects.map((r) => ({ x: host.x + r.x * s, y: host.y + r.y * s, width: r.width * s, height: r.height * s }));
    const x = Math.round(Math.min(...onCanvas.map((r) => r.x)));
    const y = Math.round(Math.min(...onCanvas.map((r) => r.y)));
    const local = onCanvas.map((r) => ({ ...r, x: r.x - x, y: r.y - y }));
    const size = measurer.measure(node, { targets: local });
    result.nodes.push({ id: node.id, x, y, width: Math.round(size.width), height: Math.round(size.height) });
    result.targets[node.id] = local;
    if (size.strokeLength !== undefined && size.strokeLength > 0) result.drawOn[node.id] = size.strokeLength;
  }
  return result;
}

/** 内置策略注册表：换算法 = 替换实现或注入 `options.strategy`。 */
export const layoutStrategies: Record<LayoutTemplate, LayoutStrategy> = {
  center: centerStrategy,
  lecture: lectureStrategy,
  derivation: derivationStrategy,
  flow: flowStrategy,
  grid: gridStrategy,
  board: boardStrategy,
  compare: compareStrategy,
  table: tableStrategy,
  timeline: timelineStrategy,
};

export const stackLayout = layoutScene;
