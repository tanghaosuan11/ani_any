import { describe, expect, it } from "vitest";
import type { Node, Scene } from "@aniany/contracts";
import { safeAreaInsets } from "@aniany/core";
import { layoutScene } from "../src/layout";
import type { Measurer } from "../src/measure";

/** 面积固定的文字块：换行宽度越宽越矮（模拟段落断行），宽度 = 换行宽度。 */
function areaMeasurer(areas: Record<string, number>): Measurer {
  return {
    profile: "test",
    measure(node: Node, options) {
      const area = areas[node.id] ?? 2000;
      const width = options?.maxWidth ?? 400;
      return { width, height: Math.ceil(area / width) };
    },
  };
}

function boardScene(withContent = false): Scene {
  return {
    id: "s1",
    layout: { template: "board" },
    nodes: [
      { id: "board", componentType: "board", props: {}, layoutIntent: { region: "board" } },
      ...(withContent ? [{ id: "n-b1", componentType: "text", props: {} }] : []),
    ],
    beats: [],
  };
}

const VIEWPORT = { width: 1920, height: 1080 };
const OPTIONS = { viewport: VIEWPORT, canvasWidth: 1920, canvasHeight: 1080, safeArea: true };
const INSET = safeAreaInsets(VIEWPORT);
const SAFE_WIDTH = 1920 - INSET.left - INSET.right;

describe("board 模板：题板铺满、常驻", () => {
  it("题板铺满安全区宽度并垂直居中，整幕常驻", () => {
    const result = layoutScene(boardScene(), areaMeasurer({ board: 20000 }), OPTIONS);
    const board = result.nodes.find((n) => n.id === "board")!;
    expect(board.x).toBe(INSET.left);
    expect(board.width).toBe(SAFE_WIDTH);
    const available = 1080 - INSET.top - INSET.bottom;
    expect(board.y).toBeCloseTo(INSET.top + (available - board.height) / 2, 0);
    expect(board.scale).toBeCloseTo(1.8 * 0.8);
    expect(result.pinned).toEqual(["board"]);
    expect(result.nodeWrapWidths["board"]).toBeCloseTo(SAFE_WIDTH / (1.8 * 0.8));
    expect(result.diagnostics).toEqual([]);
  });

  it("窄题板水平居中", () => {
    const fixed: Measurer = { profile: "fixed", measure: () => ({ width: 600, height: 200 }) };
    const result = layoutScene(boardScene(), fixed, OPTIONS);
    const board = result.nodes.find((n) => n.id === "board")!;
    expect(board.width).toBeLessThan(SAFE_WIDTH);
    expect(board.x).toBeCloseTo(INSET.left + (SAFE_WIDTH - board.width) / 2, 0);
  });

  it("题板太高放不下：缩小比例、加宽换行直到放得下", () => {
    const short = layoutScene(boardScene(), areaMeasurer({ board: 20000 }), OPTIONS);
    const tall = layoutScene(boardScene(), areaMeasurer({ board: 1200000 }), OPTIONS);
    const scaleOf = (r: typeof short) => r.nodes.find((n) => n.id === "board")!.scale ?? 1;
    expect(scaleOf(tall)).toBeLessThan(scaleOf(short));
    expect(tall.nodeWrapWidths["board"]!).toBeGreaterThan(short.nodeWrapWidths["board"]!);
    const board = tall.nodes.find((n) => n.id === "board")!;
    expect(board.y + board.height).toBeLessThanOrEqual(1080 - INSET.bottom);
  });

  it("题板顶端对齐，内容在其下方", () => {
    const result = layoutScene(boardScene(true), areaMeasurer({ board: 20000, "n-b1": 2000 }), OPTIONS);
    const board = result.nodes.find((n) => n.id === "board")!;
    const content = result.nodes.find((n) => n.id === "n-b1")!;
    expect(board.y).toBe(INSET.top);
    expect(content.y).toBeGreaterThan(board.y + board.height);
    expect(result.diagnostics).toEqual([]);
  });
});
