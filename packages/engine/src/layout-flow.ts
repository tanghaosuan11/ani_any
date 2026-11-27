import type { Scene } from "@aniany/contracts";
import type { LayoutStrategy, PlacedNode } from "./layout";
import { maxBottom, maxRight, readArrange, readOverflow, readWidthBudget, sceneContentScale, scaled } from "./layout-shared";
import type { Size } from "./measure";

/** flow（流式排列：一屏一页翻页，或大画布由相机取景）与 grid（网格铺开）两种模板。 */

/**
 * 流式排列：在区域内左到右、超宽换行；下一行放不下时另起一页（回到区域顶部）。
 * 不同页占用同一块屏幕区域，由 timeline 按 pageStarts 翻页错开显示；
 * 区域高度为无穷时永不翻页（大画布模式，画布随内容增长）。
 */
function placeFlowPaged(
  scene: Scene,
  sizes: Map<string, Size>,
  region: { x: number; y: number; width: number; height: number },
  gap: number,
  scale: number,
  column = false
): { nodes: PlacedNode[]; pageStarts: string[] } {
  const nodes: PlacedNode[] = [];
  const pageStarts: string[] = [];
  const scaledGap = Math.round(gap * scale);
  let x = region.x;
  let y = region.y;
  let rowHeight = 0;
  let pageHasContent = false;

  for (const node of scene.nodes) {
    const placed = scaled(node.id, sizes.get(node.id)!, 0, 0, scale);
    if (x > region.x && (column || x + placed.width > region.x + region.width)) {
      x = region.x;
      y += rowHeight + scaledGap;
      rowHeight = 0;
    }
    if (pageHasContent && y + placed.height > region.y + region.height) {
      x = region.x;
      y = region.y;
      rowHeight = 0;
      pageStarts.push(node.id);
    }
    nodes.push({ ...placed, x, y });
    pageHasContent = true;
    x += placed.width + scaledGap;
    rowHeight = Math.max(rowHeight, placed.height);
  }
  return { nodes, pageStarts };
}

/** 网格：cols = ceil(sqrt(n))，每个节点在单元格内居中。 */
function placeGrid(
  scene: Scene,
  sizes: Map<string, Size>,
  width: number,
  height: number,
  padding: number
): PlacedNode[] {
  const count = scene.nodes.length;
  if (count === 0) return [];
  const cols = Math.ceil(Math.sqrt(count));
  const rows = Math.ceil(count / cols);
  const cellWidth = (width - 2 * padding) / cols;
  const cellHeight = (height - 2 * padding) / rows;

  return scene.nodes.map((node, i) => {
    const size = sizes.get(node.id)!;
    const col = i % cols;
    const row = Math.floor(i / cols);
    const cellX = padding + col * cellWidth;
    const cellY = padding + row * cellHeight;
    return {
      id: node.id,
      x: Math.round(cellX + (cellWidth - size.width) / 2),
      y: Math.round(cellY + (cellHeight - size.height) / 2),
      width: size.width,
      height: size.height,
    };
  });
}


export const flowStrategy: LayoutStrategy = {
  id: "flow",
  accumulate: true,
  layout(scene, sizes, ctx) {
    // 缺省按页排版：一屏一页，像幻灯片一样翻页，相机不参与；只有显式声明 overflow=pan 才走大画布。
    if (readOverflow(scene) === "paginate") {
      const canvas = ctx.explicit ?? ctx.base;
      const region = {
        x: ctx.inset.left,
        y: ctx.inset.top,
        width: Math.max(0, canvas.width - ctx.inset.left - ctx.inset.right),
        height: Math.max(0, canvas.height - ctx.inset.top - ctx.inset.bottom),
      };
      const scale = sceneContentScale(
        scene.nodes.map((node) => sizes.get(node.id)!),
        { width: region.width, height: region.height },
        ctx.contentScale
      );
      return { canvas, ...placeFlowPaged(scene, sizes, region, ctx.gap, scale, readArrange(scene) === "column") };
    }
    // 大画布模式：画布随内容增长，由相机逐步取景。
    const budgetWidth = ctx.explicit?.width ?? readWidthBudget(scene, ctx.viewport.width);
    // 与分页共用同一套排版：区域宽 = 宽度预算、高度无限（不翻页），同样使用安全区；
    // 单个节点不超出一屏的安全区（相机无需为单个节点缩小）。
    const { inset } = ctx;
    const scale = sceneContentScale(
      scene.nodes.map((node) => sizes.get(node.id)!),
      {
        width: Math.min(budgetWidth, ctx.viewport.width) - inset.left - inset.right,
        height: ctx.viewport.height - inset.top - inset.bottom,
      },
      ctx.contentScale
    );
    const region = { x: inset.left, y: inset.top, width: budgetWidth - inset.left - inset.right, height: Number.POSITIVE_INFINITY };
    const { nodes } = placeFlowPaged(scene, sizes, region, ctx.gap, scale, readArrange(scene) === "column");
    const canvas =
      ctx.explicit ?? {
        width: Math.max(ctx.viewport.width, Math.ceil(maxRight(nodes) + inset.right)),
        height: Math.max(ctx.viewport.height, Math.ceil(maxBottom(nodes) + inset.bottom)),
      };
    return { nodes, canvas };
  },
};

export const gridStrategy: LayoutStrategy = {
  id: "grid",
  accumulate: true,
  layout(scene, sizes, ctx) {
    const budgetWidth = ctx.explicit?.width ?? readWidthBudget(scene, ctx.viewport.width);
    const layoutHeight = ctx.explicit?.height ?? ctx.viewport.height;
    const nodes = placeGrid(scene, sizes, budgetWidth, layoutHeight, ctx.padding);
    const canvas =
      ctx.explicit ?? {
        width: Math.max(ctx.viewport.width, Math.ceil(maxRight(nodes) + ctx.padding)),
        height: Math.max(ctx.viewport.height, Math.ceil(maxBottom(nodes) + ctx.padding)),
      };
    return { nodes, canvas };
  },
};
