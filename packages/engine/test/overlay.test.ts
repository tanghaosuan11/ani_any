import { describe, expect, it } from "vitest";
import type { ComponentRecipe, KernelNode, Node, PlayableDocument, Scene } from "@aniany/contracts";
import { FONT_METRICS_PROFILE, safeAreaInsets } from "@aniany/core";
import { layoutScene } from "../src/layout";
import type { Measurer } from "../src/measure";
import { buildTimeline } from "../src/timeline";
import { compileDocument } from "../src/index";

const VIEWPORT = { width: 1920, height: 1080 };

const measurer: Measurer = {
  profile: "test",
  measure(node: Node) {
    if (node.id === "board") return { width: 600, height: 300 };
    if (node.id === "panel") return { width: 400, height: 200 };
    return { width: 100, height: 40 };
  },
};

/** 题板常驻（b1）；第二拍出现一个内容节点与一个浮层，浮层里的子部件按句出现。 */
function scene(withOverlay = true): Scene {
  return {
    id: "s1",
    layout: { template: "board" },
    nodes: [
      { id: "board", beatId: "b1", componentType: "box", props: {}, layoutIntent: { region: "board" } },
      ...(withOverlay ? [{ id: "panel", beatId: "b2", componentType: "box", props: {}, layoutIntent: { region: "overlay" as const } }] : []),
    ],
    beats: [
      { id: "b1", narration: { text: "念题。" }, timeline: [] },
      {
        id: "b2",
        narration: { text: "第一句。第二句。", sentences: ["第一句。", "第二句。"] },
        timeline: [],
        ...(withOverlay ? { partChanges: [{ part: "panel#e-a", action: "show" as const }, { part: "panel#e-b", action: "show" as const, sentence: 1 }] } : {}),
      },
      { id: "b3", narration: { text: "下一个。" }, timeline: [] },
    ],
  };
}

function build(s: Scene) {
  const layout = layoutScene(s, measurer, { canvasWidth: 1920, canvasHeight: 1080, viewport: VIEWPORT, safeArea: true });
  const timeline = buildTimeline([s], new Map(layout.nodes.map((n) => [n.id, n])), undefined, new Map([["s1", {
    accumulate: layout.accumulate,
    pinned: layout.pinned,
    transient: layout.transient,
    drawOn: layout.drawOn,
    overlays: layout.overlays,
  }]]));
  return { layout, timeline };
}

describe("浮层（region=overlay）", () => {
  it("浮层不改题板位置", () => {
    const { layout } = build(scene());
    const plain = build(scene(false)).layout;
    expect(layout.nodes.find((n) => n.id === "board")).toEqual(plain.nodes.find((n) => n.id === "board"));
    const panel = layout.nodes.find((n) => n.id === "panel")!;
    const inset = safeAreaInsets(VIEWPORT);
    expect(panel.x + panel.width / 2).toBeCloseTo(inset.left + (VIEWPORT.width - inset.left - inset.right) / 2, 0);
    expect(panel.y).toBeGreaterThanOrEqual(inset.top);
    expect(panel.y + panel.height).toBeLessThanOrEqual(VIEWPORT.height - inset.bottom);
    expect(layout.overlays).toEqual(["panel"]);
    expect(layout.transient).toContain("panel");
    // 放大不超过题板文字的比例（屏幕比例 1.8 × 0.8）：浮层里的字不比原题大。
    expect(panel.width).toBe(Math.round(400 * 1.8 * 0.8));
  });

  it("浮层可贴左下角并缩小", () => {
    const s = scene();
    const panelNode = s.nodes.find((node) => node.id === "panel")!;
    panelNode.layoutIntent = { region: "overlay", overlaySlot: "bottom-left", overlayScale: 0.5, overlayDim: false };
    const { layout } = build(s);
    const panel = layout.nodes.find((node) => node.id === "panel")!;
    const inset = safeAreaInsets(VIEWPORT);
    expect(panel.x).toBe(inset.left);
    expect(Math.abs(panel.y + panel.height - (VIEWPORT.height - inset.bottom))).toBeLessThanOrEqual(1);
    expect(panel.width).toBe(Math.round(400 * 1.8 * 0.8 * 0.5));
    expect(layout.nonModalOverlays).toEqual(["panel"]);
  });

  it("标注画完后出现，分镜结束收起", () => {
    const { timeline } = build(scene());
    const b2 = timeline.beatSpans.find((s) => s.beatId === "b2")!;
    const show = timeline.entries.find((e) => e.kind === "show" && e.nodeId === "s1:panel");
    const hide = timeline.entries.find((e) => e.kind === "hide" && e.nodeId === "s1:panel");
    if (!show || show.kind !== "show" || !hide || hide.kind !== "hide") throw new Error("应有出现与收起");
    expect(show.at).toBe(b2.start + 900);
    expect(hide.at).toBe(b2.end);
    expect(timeline.entries.some((e) => e.kind === "tween" && e.nodeId === "s1:board")).toBe(false);
    const partA = timeline.entries.find((e) => e.kind === "show" && e.nodeId === "s1:panel#e-a");
    if (!partA || partA.kind !== "show") throw new Error("子部件应出现");
    expect(partA.at).toBeGreaterThanOrEqual(show.at + 300);
  });

  it("连续浮层只变淡一次，隔开的各一次", () => {
    // b1 题板；b2、b3 连续浮层；b4 无浮层；b5 浮层。
    const overlay = (beatId: string): Node => ({ id: `p-${beatId}`, beatId, componentType: "box", props: {}, layoutIntent: { region: "overlay" } });
    const s: Scene = {
      id: "s1",
      layout: { template: "board" },
      nodes: [{ id: "board", beatId: "b1", componentType: "box", props: {}, layoutIntent: { region: "board" } }, overlay("b2"), overlay("b3"), overlay("b5")],
      beats: ["b1", "b2", "b3", "b4", "b5"].map((id) => ({ id, narration: { text: "一句话。" }, timeline: [] })),
    };
    const { timeline } = build(s);
    const span = (id: string) => timeline.beatSpans.find((x) => x.beatId === id)!;
    const showAt = (id: string) => (timeline.entries.find((e) => e.kind === "show" && e.nodeId === `s1:${id}`) as { at: number }).at;
    const hideAt = (id: string) => (timeline.entries.find((e) => e.kind === "hide" && e.nodeId === `s1:${id}`) as { at: number }).at;
    const dims = timeline.entries.filter((e) => e.kind === "tween" && e.nodeId === "s1:__underlay");
    expect(dims).toHaveLength(2);
    const [first, second] = dims.map((e) => (e.kind === "tween" ? e.keyframes : []));
    // 第一段：b2 浮层出现时变淡，到 b3 结束才恢复。
    expect(first![0]).toMatchObject({ at: showAt("p-b2"), value: 1 });
    expect(first![2]).toMatchObject({ at: span("b3").end, value: 0.2 });
    // 段内：b3 的浮层在分镜开头出现，正好接上 b2 浮层的收起。
    expect(showAt("p-b3")).toBe(span("b3").start);
    expect(hideAt("p-b2")).toBe(span("b3").start);
    // 第二段（隔了 b4）：重新等描边画完再出现。
    expect(second![0]).toMatchObject({ at: span("b5").start + 900, value: 1 });
  });

  it("有浮层的幕把其余内容收进底层", () => {
    const box: ComponentRecipe = {
      type: "box",
      version: "1",
      propsSchema: { parse: (input: unknown) => input },
      measurementCapability: "measure.none",
      rendererCapabilities: ["renderer.web", "group", "rect"],
      semanticCategory: "x",
      implements: [],
      measure: () => ({ width: 400, height: 200 }),
      expand: (_p, ctx) => ({ kind: "group", id: ctx.ref("root"), children: [] }),
    };
    const compile = (s: Scene) =>
      JSON.parse(
        compileDocument(
          { schemaVersion: "2.0", id: "d", language: "zh", theme: { id: "classroom" }, assets: [], scenes: [s] },
          {
            themePreset: "classroom",
            measurerProfile: FONT_METRICS_PROFILE,
            layoutEngine: { id: "stack", version: "1" },
            components: { schemaVersion: "component-snapshot/1", id: "cs", targetProfile: "web", components: [box], contentHash: "cs" },
            limits: {},
            viewport: VIEWPORT,
          }
        ).playable
      ) as PlayableDocument;
    const ids = (node: KernelNode): string[] => {
      const inner = node.kind === "transform" ? node.child : node;
      return inner.kind === "transform" ? [] : [inner.id ?? "?"];
    };
    const sceneGroup = (doc: PlayableDocument) => (doc.scene.root.kind === "group" ? doc.scene.root.children[0]! : doc.scene.root);
    const withOverlay = sceneGroup(compile(scene()));
    if (withOverlay.kind !== "group") throw new Error("应是幕 group");
    expect(withOverlay.children.flatMap(ids)).toEqual(["s1:__underlay", "s1:panel"]);
    const underlay = withOverlay.children[0]!;
    expect(underlay.kind === "group" && underlay.children.flatMap(ids)).toEqual(["s1:board"]);
    const plain = sceneGroup(compile(scene(false)));
    expect(plain.kind === "group" && plain.children.flatMap(ids)).toEqual(["s1:board"]);
  });

  it("浮层不加底板，节点 id 不变", () => {
    const box: ComponentRecipe = {
      type: "box",
      version: "1",
      propsSchema: { parse: (input: unknown) => input },
      measurementCapability: "measure.none",
      rendererCapabilities: ["renderer.web", "group", "rect"],
      semanticCategory: "x",
      implements: [],
      measure: () => ({ width: 400, height: 200 }),
      expand: (_p, ctx) => ({ kind: "group", id: ctx.ref("root"), children: [] }),
    };
    const artifact = compileDocument(
      { schemaVersion: "2.0", id: "d", language: "zh", theme: { id: "classroom" }, assets: [], scenes: [scene()] },
      {
        themePreset: "classroom",
        measurerProfile: FONT_METRICS_PROFILE,
        layoutEngine: { id: "stack", version: "1" },
        components: { schemaVersion: "component-snapshot/1", id: "cs", targetProfile: "web", components: [box], contentHash: "cs" },
        limits: {},
        viewport: VIEWPORT,
      }
    );
    const playable = JSON.parse(artifact.playable) as PlayableDocument;
    const find = (node: KernelNode, id: string): KernelNode | undefined => {
      if (node.kind !== "transform" && node.id === id) return node;
      const children = node.kind === "group" ? node.children : node.kind === "transform" ? [node.child] : [];
      for (const child of children) {
        const hit = find(child, id);
        if (hit) return hit;
      }
      return undefined;
    };
    const panel = find(playable.scene.root, "s1:panel");
    if (!panel || panel.kind !== "group") throw new Error("浮层应是带 id 的组");
    expect(panel.children).toEqual([]);
    expect(find(playable.scene.root, "s1:board")).toBeDefined();
  });
});
