import type { Scene } from "@aniany/contracts";
import type { LayoutContext, LayoutStrategy, PlacedNode } from "./layout";
import { placeAsides, readRegion, scaled, titleBand } from "./layout-shared";
import type { Size } from "./measure";

/** board 模板：题板铺满安全区宽度（放不下逐步缩小并重新换行），讲解靠题板上的标注与旁白。 */

/** 题板放不下时逐步缩小的比例步长与下限（相对屏幕比例；再小就看不清，交给越界诊断）。 */
const BOARD_SHRINK_STEP = 0.92;
const MIN_BOARD_SCALE_RATIO = 0.5;
/** 已经到常规下限仍放不下时，允许再缩到这一档（相对屏幕比例），避免整幕越界。 */
const MIN_FIT_SCALE_RATIO = 0.3;
/** 有侧栏时题板占安全区宽度的比例（其余给侧栏，如解题流程图）。 */
const BOARD_SHARE_WITH_ASIDE = 0.42;

/**
 * 题板版式：题板（region=board，整幕常驻）铺满安全区宽度，讲解靠题板上的标注与旁白。
 * - 题板按讲解内容比例排；放不下时逐步缩小比例并按新的宽度重新换行（字变小、每行字变多），直到放得下或到下限。
 * - 题板顶端对齐内容带（下方留给字幕）；有内容节点时（其它策略复用本模板）放在题板下方、逐条替换。
 * - 有侧栏节点（region=aside）时题板与侧栏左右并排：题板在左栏，侧栏在右栏顶端对齐、等比缩放到放得下。
 */
function placeBoard(
  scene: Scene,
  sizes: Map<string, Size>,
  canvas: { width: number; height: number },
  ctx: LayoutContext
): { nodes: PlacedNode[]; wrapWidths: Record<string, number> } {
  const { inset, screenScale, contentScale } = ctx;
  const band = titleBand(scene, sizes, canvas, inset, contentScale);
  const top = Math.round(inset.top + band.height);
  const height = Math.max(0, canvas.height - inset.bottom - top);
  const fullWidth = Math.max(0, canvas.width - inset.left - inset.right);
  const gap = Math.round(ctx.gap * screenScale);
  const wrapWidths: Record<string, number> = {};
  const placed = new Map<string, PlacedNode>();
  const boards = scene.nodes.filter((node) => readRegion(node) === "board");
  const contents = scene.nodes.filter((node) => readRegion(node) === "content");
  // 有侧栏：题板（及其下方内容）收到左栏、按左栏宽度重新换行，侧栏占右栏；没有侧栏时版面不变。
  const aside = placeAsides(scene, (id, wrap) => ctx.measure(id, wrap), { left: inset.left, top, width: fullWidth, height }, { mainShare: BOARD_SHARE_WITH_ASIDE, gap: gap * 2, contentScale });
  const regionWidth = aside.mainWidth;
  for (const node of aside.placed) placed.set(node.id, node);

  const minScale = screenScale * MIN_BOARD_SCALE_RATIO;
  let boardScale = contentScale;
  let boardSizes = new Map<string, Size>();
  let boardHeight = 0;
  for (;;) {
    const wrap = regionWidth / boardScale;
    boardSizes = new Map(boards.map((node) => [node.id, ctx.measure(node.id, wrap)]));
    boardHeight = [...boardSizes.values()].reduce((sum, size) => sum + size.height * boardScale, 0) + gap * Math.max(0, boards.length - 1);
    if (boardHeight <= height || boardScale * BOARD_SHRINK_STEP < minScale) {
      for (const node of boards) wrapWidths[node.id] = wrap;
      break;
    }
    boardScale *= BOARD_SHRINK_STEP;
  }
  // 常规下限仍放不下：按实际高度再缩一次，宁可字小也不让整幕越界。
  for (let attempt = 0; attempt < 2 && boardHeight > height && boardHeight > 0; attempt++) {
    const fitted = Math.max(boardScale * (height / boardHeight), screenScale * MIN_FIT_SCALE_RATIO);
    if (fitted >= boardScale) break;
    boardScale = fitted;
    const wrap = regionWidth / boardScale;
    boardSizes = new Map(boards.map((node) => [node.id, ctx.measure(node.id, wrap)]));
    boardHeight = [...boardSizes.values()].reduce((sum, size) => sum + size.height * boardScale, 0) + gap * Math.max(0, boards.length - 1);
    for (const node of boards) wrapWidths[node.id] = wrap;
  }
  let y = top;
  // 只有题板、且没有侧栏/下方内容时，整块垂直居中：短题干贴着顶部会显得被挤在角落。
  if (boards.length > 0 && contents.length === 0 && aside.placed.length === 0) {
    y = Math.round(top + Math.max(0, height - boardHeight) / 2);
  }
  for (const node of boards) {
    const size = boardSizes.get(node.id)!;
    const x = Math.round(inset.left + (regionWidth - size.width * boardScale) / 2);
    const item = scaled(node.id, size, x, Math.round(y), boardScale);
    placed.set(node.id, item);
    y += item.height + gap;
  }

  const contentTop = Math.round(boards.length > 0 ? y : top);
  const contentHeight = Math.max(0, canvas.height - inset.bottom - contentTop);
  const contentWrap = regionWidth / Math.max(1, contentScale);
  for (const node of contents) {
    wrapWidths[node.id] = contentWrap;
    const size = ctx.measure(node.id, contentWrap);
    const fit = size.width > 0 && size.height > 0 ? Math.min(regionWidth / size.width, contentHeight / size.height) : contentScale;
    const scale = Math.max(MIN_BOARD_SCALE_RATIO, Math.min(contentScale, fit));
    const width = size.width * scale;
    placed.set(node.id, scaled(node.id, size, Math.round(inset.left + (regionWidth - width) / 2), contentTop, scale));
  }

  return {
    nodes: scene.nodes.map((node) => placed.get(node.id) ?? band.place(node.id, sizes.get(node.id)!)),
    wrapWidths,
  };
}


export const boardStrategy: LayoutStrategy = {
  id: "board",
  accumulate: false,
  layout(scene, sizes, ctx) {
    const canvas = ctx.explicit ?? ctx.base;
    return { canvas, ...placeBoard(scene, sizes, canvas, ctx) };
  },
};
