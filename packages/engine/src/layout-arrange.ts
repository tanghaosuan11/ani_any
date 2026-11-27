import type { Scene } from "@aniany/contracts";
import type { LayoutStrategy, PlacedNode } from "./layout";
import { maxBottom, maxRight } from "./layout-shared";
import type { Size } from "./measure";

/**
 * 版式类模板：表格 / 对比双栏 / 时间轴。
 *
 * 只排列幕内已有节点，不产生内容、不认学科；数据从 scene.layout 的可选字段读：
 * - table：columns（缺省 2），每列等宽、行高取该行最高节点；
 * - compare：固定两栏，前半节点在左、后半在右；
 * - timeline：左右交替、中间留出时间轴走廊。
 */

function readColumns(scene: Scene, fallback: number): number {
  const value = (scene.layout as Record<string, unknown>).columns;
  return typeof value === "number" && Number.isFinite(value) && value > 0 ? Math.max(1, Math.floor(value)) : fallback;
}

function readGutter(scene: Scene, fallback: number): number {
  const value = (scene.layout as Record<string, unknown>).gutter;
  return typeof value === "number" && Number.isFinite(value) && value > 0 ? value : fallback;
}

function regionOf(ctx: { base: { width: number; height: number }; explicit?: { width: number; height: number }; inset: { top: number; right: number; bottom: number; left: number } }) {
  const canvas = ctx.explicit ?? ctx.base;
  return {
    x: ctx.inset.left,
    y: ctx.inset.top,
    width: Math.max(0, canvas.width - ctx.inset.left - ctx.inset.right),
  };
}

function canvasFor(nodes: PlacedNode[], ctx: { base: { width: number; height: number }; explicit?: { width: number; height: number }; viewport: { width: number; height: number }; inset: { top: number; right: number; bottom: number; left: number } }) {
  if (ctx.explicit) return ctx.explicit;
  return {
    width: Math.max(ctx.viewport.width, Math.ceil(maxRight(nodes) + ctx.inset.right)),
    height: Math.max(ctx.viewport.height, Math.ceil(maxBottom(nodes) + ctx.inset.bottom)),
  };
}

export const compareStrategy: LayoutStrategy = {
  id: "compare",
  accumulate: true,
  layout(scene, _sizes, ctx) {
    const region = regionOf(ctx);
    const gap = ctx.gap;
    const columnWidth = Math.max(0, (region.width - gap) / 2);
    const half = Math.ceil(scene.nodes.length / 2);
    const nodes: PlacedNode[] = [];
    const wrapWidths: Record<string, number> = {};
    const columns = [scene.nodes.slice(0, half), scene.nodes.slice(half)];
    columns.forEach((items, column) => {
      const x0 = region.x + column * (columnWidth + gap);
      let y = region.y;
      for (const node of items) {
        const size = ctx.measure(node.id, columnWidth);
        wrapWidths[node.id] = columnWidth;
        nodes.push({ id: node.id, x: Math.round(x0 + (columnWidth - size.width) / 2), y: Math.round(y), width: size.width, height: size.height });
        y += size.height + gap;
      }
    });
    return { nodes, canvas: canvasFor(nodes, ctx), wrapWidths };
  },
};

export const tableStrategy: LayoutStrategy = {
  id: "table",
  accumulate: true,
  layout(scene, _sizes, ctx) {
    const region = regionOf(ctx);
    const columns = readColumns(scene, 2);
    const gap = ctx.gap;
    const cellWidth = Math.max(0, (region.width - gap * Math.max(0, columns - 1)) / columns);
    const measured = scene.nodes.map((node) => ({ node, size: ctx.measure(node.id, cellWidth) }));
    const rows: Array<Array<{ node: (typeof scene.nodes)[number]; size: Size }>> = [];
    for (let i = 0; i < measured.length; i += columns) rows.push(measured.slice(i, i + columns));
    const nodes: PlacedNode[] = [];
    const wrapWidths: Record<string, number> = {};
    let y = region.y;
    for (const row of rows) {
      const rowHeight = Math.max(...row.map((item) => item.size.height), 0);
      row.forEach((item, column) => {
        const x0 = region.x + column * (cellWidth + gap);
        wrapWidths[item.node.id] = cellWidth;
        nodes.push({
          id: item.node.id,
          x: Math.round(x0 + (cellWidth - item.size.width) / 2),
          y: Math.round(y + (rowHeight - item.size.height) / 2),
          width: item.size.width,
          height: item.size.height,
        });
      });
      y += rowHeight + gap;
    }
    return { nodes, canvas: canvasFor(nodes, ctx), wrapWidths };
  },
};

export const timelineStrategy: LayoutStrategy = {
  id: "timeline",
  accumulate: true,
  layout(scene, _sizes, ctx) {
    const region = regionOf(ctx);
    const gap = ctx.gap;
    const gutter = readGutter(scene, 96);
    const columnWidth = Math.max(0, (region.width - gutter) / 2);
    const nodes: PlacedNode[] = [];
    const wrapWidths: Record<string, number> = {};
    let y = region.y;
    scene.nodes.forEach((node, index) => {
      const size = ctx.measure(node.id, columnWidth);
      wrapWidths[node.id] = columnWidth;
      const left = index % 2 === 0;
      const x = left
        ? region.x + columnWidth - size.width
        : region.x + columnWidth + gutter;
      nodes.push({ id: node.id, x: Math.round(x), y: Math.round(y), width: size.width, height: size.height });
      y += size.height + gap;
    });
    return { nodes, canvas: canvasFor(nodes, ctx), wrapWidths };
  },
};
