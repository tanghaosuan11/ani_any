import { describe, expect, it } from "vitest";
import type { ComponentRecipe, PlayableDocument, SceneDocument } from "@aniany/contracts";
import { FONT_METRICS_PROFILE, safeAreaInsets } from "@aniany/core";
import { compileDocument } from "../src/index";

/** 探针组件：只看布局 / 定时，不关心内容；给定盒子时占满盒子（与浮层卡片一致），否则用固定尺寸。 */
function box(type: string, width: number, height: number): ComponentRecipe {
  return {
    type,
    version: "1",
    propsSchema: { parse: (input: unknown) => input },
    measurementCapability: "measure.none",
    rendererCapabilities: ["renderer.web", "group"],
    semanticCategory: "x",
    implements: [],
    measure: (_props, ctx) => ctx?.box ?? { width, height },
    expand: (_props, ctx) => ({ kind: "group", id: ctx.ref("root"), children: [] }),
  };
}

function doc(withUi: boolean): SceneDocument {
  return {
    schemaVersion: "2.0",
    id: "d",
    language: "zh",
    theme: { id: "classroom" },
    assets: [],
    scenes: [
      {
        id: "s1",
        layout: { template: "center" },
        nodes: [{ id: "n-b2", beatId: "b2", componentType: "card", props: {} }],
        beats: [
          { id: "b1", narration: { text: "知识点讲解" }, timeline: [] },
          { id: "b2", narration: { text: "开始做题" }, timeline: [] },
        ],
      },
    ],
    ...(withUi
      ? {
          ui: {
            nodes: [
              { id: "card", beatId: "b1", componentType: "card", props: {}, layoutIntent: { uiSlot: "overlay", collapseTo: "entry" } },
              { id: "entry", beatId: "b1", componentType: "entry", props: {}, layoutIntent: { uiSlot: "top-left" } },
            ],
            interactions: [{ id: "reveal-card", kind: "reveal", trigger: "entry", targets: ["card"] }],
          },
        }
      : {}),
  };
}

const VIEWPORT = { width: 1920, height: 1080 };

function compile(withUi: boolean): PlayableDocument {
  const artifact = compileDocument(doc(withUi), {
    themePreset: "classroom",
    measurerProfile: FONT_METRICS_PROFILE,
    layoutEngine: { id: "stack", version: "1" },
    components: { schemaVersion: "component-snapshot/1", id: "cs", targetProfile: "web", components: [box("card", 400, 300), box("entry", 60, 20)], contentHash: "cs" },
    limits: {},
    viewport: VIEWPORT,
  });
  expect(artifact.ok).toBe(true);
  return JSON.parse(artifact.playable) as PlayableDocument;
}

function placementOf(root: NonNullable<PlayableDocument["ui"]>["root"], id: string) {
  if (root.kind !== "group") throw new Error("应为 group");
  for (const child of root.children) {
    if (child.kind === "transform" && (child.child as { id?: string }).id === id) return child.matrix;
  }
  throw new Error(`找不到 ${id}`);
}

describe("界面层（屏幕空间）编译", () => {
  it("界面层单独成树", () => {
    const withUi = compile(true);
    const without = compile(false);
    expect(withUi.ui).toBeDefined();
    expect(JSON.stringify(withUi.scene)).not.toContain("ui:");
    expect(withUi.camera).toEqual(without.camera);
  });

  it("overlay 居中，top-left 贴边", () => {
    const ui = compile(true).ui!.root;
    const card = placementOf(ui, "ui:card");
    expect(card.a).toBeCloseTo(1.44);
    // 盒子 = 屏幕 2/3（1280×720）→ 居中于 (320, 180)。
    expect([card.e, card.f]).toEqual([320, 180]);
    const entry = placementOf(ui, "ui:entry");
    const margin = Math.round(1080 * 0.025);
    expect([entry.e, entry.f, entry.a]).toEqual([margin, margin, 1.8]);
    expect(margin).toBeLessThan(safeAreaInsets(VIEWPORT).left);
  });

  it("卡片随 beat 出现，收起到按钮位", () => {
    const playable = compile(true);
    const b1 = playable.timeline.find((e) => e.kind === "narration" && e.beatId === "b1");
    if (!b1 || b1.kind !== "narration") throw new Error("应有旁白");
    const of = (nodeId: string, kind: string) => playable.timeline.filter((e) => e.kind === kind && "nodeId" in e && e.nodeId === nodeId);
    const show = of("ui:card", "show")[0]!;
    expect(show.kind === "show" && show.at).toBe(b1.at);
    const scale = of("ui:card", "tween").find((e) => e.kind === "tween" && e.property === "scale");
    if (!scale || scale.kind !== "tween") throw new Error("应有缩放");
    // 收起终点 = 入口尺寸（60 × 1.8）÷ 卡片尺寸（1280）。
    expect(scale.keyframes.at(-1)!.value).toBeCloseTo((60 * 1.8) / 1280, 2);
    const collapseEnd = scale.keyframes.at(-1)!.at;
    const hide = of("ui:card", "hide")[0]!;
    expect(hide.kind === "hide" && hide.at).toBe(collapseEnd);
    const entryShow = of("ui:entry", "show")[0]!;
    expect(entryShow.kind === "show" && entryShow.at).toBe(collapseEnd);
  });

  it("交互：冻结在卡片收起前一刻（讲完时最终形成的样子）", () => {
    const playable = compile(true);
    const scale = playable.timeline.find((e) => e.kind === "tween" && e.nodeId === "ui:card" && e.property === "scale");
    if (!scale || scale.kind !== "tween") throw new Error("应有缩放");
    expect(playable.interactions).toEqual([
      {
        id: "reveal-card",
        kind: "reveal",
        trigger: "ui:entry",
        targets: ["ui:card"],
        freezeAt: scale.keyframes[0]!.at - 1,
        // 展开的是浮层：展开期间下面的幕变淡（与播放中一致）。
        dim: { nodeIds: ["scene:s1"], opacity: 0.3 },
        // 命中区域 = 界面层布局位置（屏幕像素）：入口 60×20 按屏幕比例 1.8 放大、贴左上角；卡片为居中的 2/3 屏。
        hitAreas: {
          trigger: { x: 27, y: 27, width: 108, height: 36, space: "screen" },
          targets: [{ x: 320, y: 180, width: 1280, height: 720, space: "screen" }],
        },
      },
    ]);
  });

  it("浮层出现时所属幕变淡，收起后恢复", () => {
    const playable = compile(true);
    const dims = playable.timeline.filter((e) => e.kind === "tween" && e.nodeId === "scene:s1" && e.property === "opacity");
    expect(dims).toHaveLength(1);
    const dim = dims[0]!;
    if (dim.kind !== "tween") throw new Error("应为补间");
    const show = playable.timeline.find((e) => e.kind === "show" && e.nodeId === "ui:card");
    const scale = playable.timeline.find((e) => e.kind === "tween" && e.nodeId === "ui:card" && e.property === "scale");
    if (!show || show.kind !== "show" || !scale || scale.kind !== "tween") throw new Error("应有出现与缩放");
    expect(dim.keyframes.map((k) => [k.at, k.value])).toEqual([
      [show.at, 1],
      [show.at + 300, 0.3],
      [scale.keyframes[0]!.at, 0.3],
      [scale.keyframes.at(-1)!.at, 1],
    ]);
  });

  it("按需浮层正常播放时隐藏", () => {
    const base = doc(false);
    const document: SceneDocument = {
      ...base,
      ui: {
        nodes: [
          { id: "entry", beatId: "b1", componentType: "entry", props: {}, layoutIntent: { uiSlot: "top-left" } },
          { id: "paper", beatId: "b1", componentType: "card", props: {}, layoutIntent: { uiSlot: "overlay", appear: "on-demand" } },
          { id: "paper-entry", beatId: "b2", componentType: "entry", props: {}, layoutIntent: { uiSlot: "top-left" } },
        ],
        interactions: [{ id: "reveal-paper", kind: "reveal", trigger: "paper-entry", targets: ["paper"] }],
      },
    };
    const artifact = compileDocument(document, {
      themePreset: "classroom",
      measurerProfile: FONT_METRICS_PROFILE,
      layoutEngine: { id: "stack", version: "1" },
      components: { schemaVersion: "component-snapshot/1", id: "cs", targetProfile: "web", components: [box("card", 400, 300), box("entry", 60, 20)], contentHash: "cs" },
      limits: {},
      viewport: VIEWPORT,
    });
    expect(artifact.ok).toBe(true);
    const playable = JSON.parse(artifact.playable) as PlayableDocument;
    const paper = playable.timeline.filter((e) => "nodeId" in e && e.nodeId === "ui:paper");
    expect(paper.map((e) => [e.kind, "at" in e ? e.at : undefined])).toEqual([["hide", 0]]);
    expect(playable.timeline.some((e) => e.kind === "tween" && e.nodeId === "scene:s1")).toBe(false);
    expect(playable.interactions![0]).toMatchObject({ targets: ["ui:paper"], dim: { nodeIds: ["scene:s1"], opacity: 0.3 } });
    const margin = Math.round(1080 * 0.025);
    const first = placementOf(playable.ui!.root, "ui:entry");
    const second = placementOf(playable.ui!.root, "ui:paper-entry");
    expect([first.e, second.e, second.f]).toEqual([margin, margin + Math.round(60 * 1.8) + margin, margin]);
  });

  it("没有界面层时不输出 ui 字段", () => {
    const playable = compile(false);
    expect(playable).not.toHaveProperty("ui");
    expect(playable).not.toHaveProperty("interactions");
  });
});
