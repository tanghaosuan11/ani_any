import type { KernelNode } from "@aniany/contracts";

/**
 * 流程图 / 卡片可用的通用图标资产。
 * 只在 kernel path 里绘制，Web 与 Skia 共用；id 词汇在 contracts，路径美术在本文件。
 */

const ICONS: Record<string, string> = {
  start: "M8 5v14l11-7z",
  prepare: "M4 8l8-4 8 4-8 4zM4 8v8l8 4 8-4V8M12 12v8",
  step: "M5 12h14M13 6l6 6-6 6",
  branch: "M12 20V10M12 10L7 5M12 10l5-5",
  result: "M6 3v18M6 4h11l-2 4 2 4H6",
  warning: "M12 3l9 17H3zM12 9v4M12 16v1",
  check: "M5 12l4 4L19 6",
  plus: "M12 5v14M5 12h14",
  repeat: "M17 2l4 4-4 4M3 11V9a3 3 0 013-3h14M7 22l-4-4 4-4M21 13v2a3 3 0 01-3 3H4",
  skip: "M5 5v14l10-7zM19 5v14",
  draw: "M12 3v11M8 10l4 4 4-4M5 21h14",
  card: "M4 7h16v10H4z",
};

const ICON_BOX = 24;

export function hasFlowIcon(id: string | undefined): boolean {
  return id !== undefined && ICONS[id] !== undefined;
}

/** 图标节点：24×24 路径缩放到 size，默认描边，无外部资源。 */
export function flowIconKernel(id: string, x: number, y: number, size: number, token = "ui.ink.700"): KernelNode | undefined {
  const d = ICONS[id];
  if (!d) return undefined;
  const scale = size / ICON_BOX;
  return {
    kind: "transform",
    matrix: { a: scale, b: 0, c: 0, d: scale, e: Math.round(x * 10) / 10, f: Math.round(y * 10) / 10 },
    child: {
      kind: "leaf",
      shape: { kind: "path", d },
      paint: [{ kind: "stroke", token, width: 2 }],
    },
  };
}
