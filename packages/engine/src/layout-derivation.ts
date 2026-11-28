import type { Scene } from "@aniany/contracts";
import { SPACING, type Insets } from "@aniany/core";
import type { LayoutStrategy, PlacedNode } from "./layout";
import { placeAsides, readRegion, scaled, titleBand } from "./layout-shared";
import type { Size } from "./measure";

/** derivation 模板：推导板书（等号对齐、逐行堆叠、累积显示且旧行变淡、放不下翻页）。 */

/** 推导行距（基准画布像素，随内容比例缩放）。 */
const DERIVATION_LINE_GAP = SPACING.md;
/** 单行比内容带还宽 / 还高时允许缩小的下限（再小就看不清，交给越界诊断）。 */
const MIN_DERIVATION_SCALE = 0.5;
/** 等号列的位置（内容区宽度的比例）：固定不随本幕内容变，各幕的等号在同一处，换幕不左右跳。 */
const DERIVATION_COLUMN_RATIO = 0.5;
/** 有侧栏时推导板书占安全区宽度的比例（公式比原题更宽，比题板模板多留一些）；其余给侧栏。 */
const DERIVATION_SHARE_WITH_ASIDE = 0.5;

/**
 * 推导板书：标题带 + 内容从顶部起逐行竖向堆叠。
 * - 带对齐锚点（等号）的行把锚点放在固定的等号列上；没有锚点的行与本幕对齐块的左边缘对齐（整幕都没有锚点时居中）；
 * - 按行适配：每行按讲解内容比例排，只有放不下的那一行单独缩小，不连累整幕；
 * - 行数多时翻页（pageStarts），不因行数缩小字号；
 * - 有侧栏节点（region=aside，如解题流程图）时板书收到左栏（等号列、换页都按左栏算），侧栏在右栏。
 */
function placeDerivation(
  scene: Scene,
  sizes: Map<string, Size>,
  canvas: { width: number; height: number },
  inset: Insets,
  contentScale: number
): { nodes: PlacedNode[]; pageStarts: string[] } {
  const band = titleBand(scene, sizes, canvas, inset, contentScale);
  const contentTop = inset.top + band.height;
  const contentHeight = Math.max(0, canvas.height - inset.bottom - contentTop);
  const fullWidth = Math.max(0, canvas.width - inset.left - inset.right);
  const aside = placeAsides(scene, (id) => sizes.get(id)!, { left: inset.left, top: contentTop, width: fullWidth, height: contentHeight }, {
    mainShare: DERIVATION_SHARE_WITH_ASIDE,
    gap: Math.round(DERIVATION_LINE_GAP * contentScale * 2),
    contentScale,
  });
  const regionWidth = aside.mainWidth;
  const lines = scene.nodes.filter((node) => readRegion(node) === "content").map((node) => ({ id: node.id, size: sizes.get(node.id)! }));

  const left = inset.left;
  const right = inset.left + regionWidth;
  const columnX = left + regionWidth * DERIVATION_COLUMN_RATIO;
  const aligned = lines.filter((line) => line.size.alignX !== undefined);
  // 没有锚点的行的左边缘：本幕对齐块按标准比例时的最左端（放不下时贴安全区左边）。
  const blockLeft = Math.max(left, columnX - Math.max(0, ...aligned.map((line) => line.size.alignX!)) * contentScale);

  // 按行适配：标准比例放得下就用标准比例，放不下的那一行单独缩小（不低于下限，再小交给越界诊断）。
  const fit = (scale: number, limit: number, extent: number) => (extent > 0 ? Math.min(scale, limit / extent) : scale);
  const laid = lines.map((line) => {
    const { width, height, alignX } = line.size;
    let scale = fit(contentScale, contentHeight, height);
    let x: (s: number) => number;
    if (alignX !== undefined) {
      scale = fit(fit(scale, columnX - left, alignX), right - columnX, width - alignX);
      x = (s) => columnX - alignX * s;
    } else if (aligned.length > 0) {
      scale = fit(scale, right - blockLeft, width);
      x = () => blockLeft;
    } else {
      scale = fit(scale, regionWidth, width);
      x = (s) => left + (regionWidth - width * s) / 2;
    }
    scale = Math.max(MIN_DERIVATION_SCALE, scale);
    return { ...line, scale, x: x(scale) };
  });

  // 分页：累计行高超过内容带就另起一页（行距按标准比例）。
  const gap = DERIVATION_LINE_GAP * contentScale;
  const pages: Array<typeof laid> = [[]];
  let used = 0;
  for (const line of laid) {
    const h = line.size.height * line.scale;
    const page = pages[pages.length - 1]!;
    const next = page.length === 0 ? h : used + gap + h;
    if (page.length > 0 && next > contentHeight) {
      pages.push([line]);
      used = h;
    } else {
      page.push(line);
      used = next;
    }
  }

  // 单页短板书在内容带里垂直居中；多页仍从顶部写，避免翻页时整块上下跳。
  const placedLines = new Map<string, PlacedNode>(aside.placed.map((node) => [node.id, node]));
  for (const page of pages) {
    const pageHeight = page.reduce((sum, line) => sum + line.size.height * line.scale, 0) + gap * Math.max(0, page.length - 1);
    let y = pages.length === 1 && pageHeight < contentHeight * 0.6 ? Math.round(contentTop + (contentHeight - pageHeight) / 2) : contentTop;
    for (const line of page) {
      placedLines.set(line.id, scaled(line.id, line.size, Math.round(line.x), Math.round(y), line.scale));
      y += line.size.height * line.scale + gap;
    }
  }

  return {
    nodes: scene.nodes.map((node) => placedLines.get(node.id) ?? band.place(node.id, sizes.get(node.id)!)),
    pageStarts: pages.slice(1).map((page) => page[0]!.id),
  };
}


export const derivationStrategy: LayoutStrategy = {
  id: "derivation",
  accumulate: true,
  dimHistory: true,
  layout(scene, sizes, ctx) {
    const canvas = ctx.explicit ?? ctx.base;
    return { canvas, ...placeDerivation(scene, sizes, canvas, ctx.inset, ctx.contentScale) };
  },
};
