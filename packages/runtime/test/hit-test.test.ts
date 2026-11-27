import { describe, expect, it } from "vitest";
import { PlaybackEngine, hitTest } from "../src/index";

const at = { sceneId: "s1", beatId: "b1" };
const leaf = (id: string) => ({ kind: "leaf", id, shape: { kind: "rect", size: { width: 10, height: 10 } }, paint: [] });

/** 入口 0～100 隐藏、100 起出现；卡片按需出现。命中区域：入口 (10,10,50,20)，卡片 (100,100,400,300)。 */
function engineOf(extra: Record<string, unknown> = {}): PlaybackEngine {
  return new PlaybackEngine(
    JSON.stringify({
      schemaVersion: "playable/2",
      documentId: "d",
      theme: { id: "classroom" },
      viewport: { width: 800, height: 600 },
      scene: { root: { kind: "group", id: "scene:s1", children: [] } },
      ui: { root: { kind: "group", children: [leaf("ui:entry"), leaf("ui:card")] } },
      interactions: [
        {
          id: "reveal",
          kind: "reveal",
          trigger: "ui:entry",
          targets: ["ui:card"],
          freezeAt: 0,
          hitAreas: {
            trigger: { x: 10, y: 10, width: 50, height: 20, space: "screen" },
            targets: [{ x: 100, y: 100, width: 400, height: 300, space: "screen" }],
          },
        },
      ],
      timeline: [
        { kind: "hide", ...at, nodeId: "ui:card", at: 0 },
        { kind: "show", ...at, nodeId: "ui:entry", at: 100, duration: 0 },
      ],
      duration: 1000,
      ...extra,
    })
  );
}

describe("命中测试（各渲染端共用）", () => {
  it("触发点只有可见时才能点；点在区域外不命中", () => {
    const engine = engineOf();
    engine.seek(50);
    expect(hitTest(engine, { x: 20, y: 20 })).toBeUndefined();
    engine.seek(200);
    expect(hitTest(engine, { x: 20, y: 20 })).toEqual({ interactionId: "reveal", role: "trigger" });
    expect(hitTest(engine, { x: 61, y: 20 })).toBeUndefined();
  });

  it("目标只在展开时可点（点目标 = 收起）", () => {
    const engine = engineOf();
    engine.seek(200);
    expect(hitTest(engine, { x: 200, y: 200 })).toBeUndefined();
    engine.toggleInteraction("reveal");
    expect(hitTest(engine, { x: 200, y: 200 })).toEqual({ interactionId: "reveal", role: "target" });
  });

  it("区域按相机换算，zoom 2 对齐中心", () => {
    const engine = engineOf({
      camera: [{ at: 0, cx: 1000, cy: 1000, zoom: 2 }],
      interactions: [
        {
          id: "world",
          kind: "reveal",
          trigger: "ui:entry",
          targets: ["ui:card"],
          freezeAt: 0,
          hitAreas: {
            trigger: { x: 990, y: 990, width: 20, height: 20, space: "world" },
            targets: [{ x: 0, y: 0, width: 1, height: 1, space: "world" }],
          },
        },
      ],
    });
    engine.seek(200);
    expect(hitTest(engine, { x: 400, y: 300 })).toEqual({ interactionId: "world", role: "trigger" });
    // 屏幕上离中心 30px = 世界里 15，超出 ±10 的区域。
    expect(hitTest(engine, { x: 430, y: 300 })).toBeUndefined();
  });

  it("没有命中区域的交互（旧 playable）不参与", () => {
    const engine = engineOf({ interactions: [{ id: "old", kind: "reveal", trigger: "ui:entry", targets: ["ui:card"], freezeAt: 0 }] });
    engine.seek(200);
    expect(hitTest(engine, { x: 20, y: 20 })).toBeUndefined();
  });
});
