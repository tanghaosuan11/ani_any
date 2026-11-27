import { DEFAULT_GAP, DEFAULT_PADDING, type FigureLayoutStrategy, type FigureNodePlacement, canvasOf, centeredNodeAt, figureNodeSize } from "./layout-core";

export const gridLayout: FigureLayoutStrategy = {
  id: "figure.layout.grid/1",
  layout(graph, ctx) {
    const nodes = graph.nodes ?? [];
    if (nodes.length === 0) return { nodes: [], canvas: canvasOf(0, 0, ctx), diagnostics: [] };

    const gap = ctx.gap ?? graph.layoutHints?.gap ?? DEFAULT_GAP;
    const padding = ctx.padding ?? DEFAULT_PADDING;
    const columns = graph.layoutHints?.columns ?? Math.ceil(Math.sqrt(nodes.length));
    const rows = Math.ceil(nodes.length / columns);

    const sizes = new Map(nodes.map((n) => [n.id, figureNodeSize(n, ctx)]));
    const cellWidth = Math.max(...[...sizes.values()].map((s) => s.width));
    const cellHeight = Math.max(...[...sizes.values()].map((s) => s.height));

    const contentWidth = padding * 2 + columns * cellWidth + (columns - 1) * gap;
    const contentHeight = padding * 2 + rows * cellHeight + (rows - 1) * gap;

    const placements: FigureNodePlacement[] = nodes.map((node, i) => {
      const col = i % columns;
      const row = Math.floor(i / columns);
      const center = {
        x: padding + col * (cellWidth + gap) + cellWidth / 2,
        y: padding + row * (cellHeight + gap) + cellHeight / 2,
      };
      return {
        id: node.id,
        at: centeredNodeAt(node, center, ctx),
        ...(node.data?.rotate !== undefined && typeof node.data.rotate === "number" ? { rotate: node.data.rotate } : {}),
        ...(node.data?.scale !== undefined && typeof node.data.scale === "number" ? { scale: node.data.scale } : {}),
      };
    });

    return {
      nodes: placements,
      canvas: canvasOf(contentWidth, contentHeight, ctx),
      diagnostics: [],
    };
  },
};
