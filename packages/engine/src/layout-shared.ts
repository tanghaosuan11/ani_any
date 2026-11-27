import type { Node, Scene } from "@aniany/contracts";
import { SPACING, type Insets } from "@aniany/core";
import type { PlacedNode } from "./layout";
import type { Size } from "./measure";

/** 布局策略共用的读取与几何工具（各策略文件与 layout.ts 共用）。 */

/** lecture 单内容节点的最大放大倍数（保持清晰与克制）。 */
export const MAX_CONTENT_SCALE = 1.8;

/** 以图元为主的组件：放大只改图元尺寸，按内容区边界填满即可，不需要文字那种克制上限。 */
const DRAWING_COMPONENTS = new Set(["diagram", "flowchart", "geometry", "plot"]);

/** 单内容 fill 的放大上限：文字类封顶，图元类不设上限（仍受「放得进内容区」约束）。 */
export function fillScaleCap(node: Node): number {
  return DRAWING_COMPONENTS.has(node.componentType) ? Number.POSITIVE_INFINITY : MAX_CONTENT_SCALE;
}

export type Align = "left" | "center" | "right";

export function readAlign(scene: Scene): Align {
  const align = (scene.layout as Record<string, unknown>).align;
  return align === "left" || align === "right" || align === "center" ? align : "center";
}

/** 节点语义分区：title（顶部标题带）/ board（题板）/ content（内容带，缺省）。 */
export function readRegion(node: Node): "title" | "content" | "board" | "aside" {
  const region = node.layoutIntent?.region;
  return region === "title" || region === "board" || region === "aside" ? region : "content";
}

/** 读取画布宽度预算（给 flow 换行/grid 列宽用）。 */
export function readWidthBudget(scene: Scene, viewportWidth: number): number {
  const budget = (scene.layout as Record<string, unknown>).widthBudget;
  if (typeof budget === "number" && budget > 0) return budget;
  if (budget === "wide") return Math.round(viewportWidth * 2);
  return viewportWidth;
}

export function maxRight(nodes: PlacedNode[]): number {
  return nodes.reduce((m, n) => Math.max(m, n.x + n.width), 0);
}

export function maxBottom(nodes: PlacedNode[]): number {
  return nodes.reduce((m, n) => Math.max(m, n.y + n.height), 0);
}

/**
 * 场景统一内容缩放：上限为屏幕比例（视口相对基准画布），同时保证每个节点都放得进区域。
 * 只放大不缩小：放不下时保持原尺寸，越界仍由诊断报告。同一幕统一一个比例，
 * 公式之间的 term morph 才能在同一尺度下插值。
 */
export function sceneContentScale(sizes: Size[], region: { width: number; height: number }, maxScale: number, minScale = 1): number {
  let scale = maxScale;
  for (const size of sizes) {
    if (size.width > 0 && size.height > 0) {
      scale = Math.min(scale, region.width / size.width, region.height / size.height);
    }
  }
  return Math.max(minScale, scale);
}

/**
 * 侧栏（region=aside）：主内容收到左栏，侧栏节点在右栏顶端对齐、等比缩放到放得下（不超过内容比例）。
 * 没有侧栏节点时主内容宽度不变、不放任何东西。board / derivation 模板共用。
 */
export function placeAsides(
  scene: Scene,
  sizeOf: (nodeId: string, wrapWidth: number) => Size,
  area: { left: number; top: number; width: number; height: number },
  options: { mainShare: number; gap: number; contentScale: number }
): { mainWidth: number; placed: PlacedNode[] } {
  const asides = scene.nodes.filter((node) => readRegion(node) === "aside");
  if (asides.length === 0) return { mainWidth: area.width, placed: [] };
  const mainWidth = Math.round(area.width * options.mainShare);
  const asideLeft = Math.round(area.left + mainWidth + options.gap);
  const asideWidth = Math.max(0, area.width - mainWidth - options.gap);
  const placed = asides.map((node) => {
    const size = sizeOf(node.id, asideWidth / Math.max(1, options.contentScale));
    const fit = size.width > 0 && size.height > 0 ? Math.min(asideWidth / size.width, area.height / size.height) : options.contentScale;
    const scale = Math.min(options.contentScale, fit);
    return scaled(node.id, size, Math.round(asideLeft + (asideWidth - size.width * scale) / 2), Math.round(area.top), scale);
  });
  return { mainWidth, placed };
}

export function scaled(id: string, size: Size, x: number, y: number, scale: number): PlacedNode {
  return {
    id,
    x,
    y,
    width: Math.round(size.width * scale),
    height: Math.round(size.height * scale),
    ...(scale !== 1 ? { scale } : {}),
  };
}

/** 溢出意图：一屏放不下时翻页（缺省）还是大画布由相机取景（scene.layout.overflow）。 */
export function readOverflow(scene: Scene): "paginate" | "pan" {
  return (scene.layout as Record<string, unknown>).overflow === "pan" ? "pan" : "paginate";
}

/** 流式排列意图：column = 一行一条（scene.layout.arrange），缺省 inline。 */
export function readArrange(scene: Scene): "inline" | "column" {
  return (scene.layout as Record<string, unknown>).arrange === "column" ? "column" : "inline";
}

/** 内容尺寸意图：fill = 单个内容节点尽量填满内容区（scene.layout.contentFit）。 */
export function wantsFill(scene: Scene): boolean {
  return (scene.layout as Record<string, unknown>).contentFit === "fill";
}

/** 标题带：按标题节点实测高度 + 间距、与讲解内容同一比例放大；无标题节点时高度为 0。 */
export function titleBand(
  scene: Scene,
  sizes: Map<string, Size>,
  canvas: { width: number; height: number },
  inset: Insets,
  contentScale: number
): { height: number; place(id: string, size: Size): PlacedNode } {
  const titles = scene.nodes.filter((node) => readRegion(node) === "title");
  const maxScale = contentScale;
  const regionWidth = Math.max(0, canvas.width - inset.left - inset.right);
  const titleHeight = Math.max(0, ...titles.map((node) => sizes.get(node.id)?.height ?? 0));
  const height = titles.length > 0 ? Math.round((titleHeight + SPACING.md) * Math.max(1, maxScale)) : 0;
  return {
    height,
    place(id, size) {
      const scale = sceneContentScale([size], { width: regionWidth, height }, maxScale);
      const width = Math.round(size.width * scale);
      const x = Math.round(inset.left + (regionWidth - width) / 2);
      return scaled(id, size, x, Math.round(inset.top), scale);
    },
  };
}
