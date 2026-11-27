import { describe, expect, it } from "vitest";
import type { Node, Scene } from "@aniany/contracts";
import { safeAreaInsets } from "@aniany/core";
import { layoutScene } from "../src/layout";
import type { Measurer } from "../src/measure";

const VIEWPORT = { width: 1920, height: 1080 };

/** 题板按换行宽度变高（宽度越窄行数越多）；侧栏固定尺寸。 */
const measurer: Measurer = {
  profile: "test",
  measure(node: Node, options) {
    if (node.id === "board") {
      const wrap = options?.maxWidth ?? 1600;
      return { width: wrap, height: Math.ceil(1200 / wrap) * 40 };
    }
    if (node.id === "flow") return { width: 1100, height: 900 };
    return { width: 100, height: 40 };
  },
};

function scene(withAside: boolean): Scene {
  return {
    id: "s1",
    layout: { template: "board" },
    nodes: [
      { id: "board", beatId: "b1", componentType: "box", props: {}, layoutIntent: { region: "board" } },
      ...(withAside ? [{ id: "flow", beatId: "b1", componentType: "box", props: {}, layoutIntent: { region: "aside" as const } }] : []),
    ],
    beats: [{ id: "b1", narration: { text: "读题。" }, timeline: [] }],
  };
}

const layout = (s: Scene) => layoutScene(s, measurer, { canvasWidth: 1920, canvasHeight: 1080, viewport: VIEWPORT, safeArea: true });

describe("题板版式的侧栏（region=aside）", () => {
  it("题板左栏，侧栏右栏不重叠", () => {
    const result = layout(scene(true));
    const board = result.nodes.find((n) => n.id === "board")!;
    const flow = result.nodes.find((n) => n.id === "flow")!;
    const inset = safeAreaInsets(VIEWPORT);
    expect(board.x + board.width).toBeLessThan(flow.x);
    expect(flow.x + flow.width).toBeLessThanOrEqual(VIEWPORT.width - inset.right + 1);
    expect(flow.y + flow.height).toBeLessThanOrEqual(VIEWPORT.height - inset.bottom + 1);
    expect(board.y).toBe(flow.y);
    expect(result.pinned).toContain("flow");
  });

  it("板书排左栏，侧栏在右栏不重叠", () => {
    const derivation = (withAside: boolean): Scene => ({
      id: "s2",
      layout: { template: "derivation" },
      nodes: [
        { id: "l1", beatId: "b1", componentType: "box", props: {} },
        { id: "l2", beatId: "b2", componentType: "box", props: {} },
        ...(withAside ? [{ id: "flow", beatId: "b1", componentType: "box", props: {}, layoutIntent: { region: "aside" as const } }] : []),
      ],
      beats: [
        { id: "b1", narration: { text: "一。" }, timeline: [] },
        { id: "b2", narration: { text: "二。" }, timeline: [] },
      ],
    });
    const withAside = layout(derivation(true));
    const flow = withAside.nodes.find((n) => n.id === "flow")!;
    for (const id of ["l1", "l2"]) {
      const line = withAside.nodes.find((n) => n.id === id)!;
      expect(line.x + line.width).toBeLessThan(flow.x);
    }
    expect(withAside.pinned).toContain("flow");
    const plain = layout(derivation(false));
    const lineX = (r: typeof plain, id: string) => r.nodes.find((n) => n.id === id)!.x;
    expect(lineX(withAside, "l1")).toBeLessThanOrEqual(lineX(plain, "l1"));
  });

  it("超高题板缩到安全区内", () => {
    const huge: Measurer = { profile: "test", measure: () => ({ width: 2112, height: 1391 }) };
    const s: Scene = {
      id: "s3",
      layout: { template: "board" },
      nodes: [{ id: "board", beatId: "b1", componentType: "box", props: {}, layoutIntent: { region: "board" } }],
      beats: [{ id: "b1", narration: { text: "读题。" }, timeline: [] }],
    };
    const result = layoutScene(s, huge, { canvasWidth: 1920, canvasHeight: 1080, viewport: VIEWPORT, safeArea: true });
    const board = result.nodes.find((n) => n.id === "board")!;
    const inset = safeAreaInsets(VIEWPORT);
    expect(board.y + board.height).toBeLessThanOrEqual(VIEWPORT.height - inset.bottom + 1);
    expect(result.diagnostics).toEqual([]);
  });

  it("没有侧栏：版面与原来相同（题板铺满安全区宽度）", () => {
    const plain = layout(scene(false));
    const inset = safeAreaInsets(VIEWPORT);
    const board = plain.nodes.find((n) => n.id === "board")!;
    expect(board.width).toBeGreaterThan((VIEWPORT.width - inset.left - inset.right) * 0.9);
  });
});
