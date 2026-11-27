import { describe, expect, it } from "vitest";
import { PlaybackEngine } from "../src/index";

function playableWithCamera(): string {
  return JSON.stringify({
    schemaVersion: "playable/2",
    documentId: "doc",
    theme: { id: "classroom" },
    scene: { root: { kind: "group", children: [] } },
    timeline: [],
    duration: 1000,
    viewport: { width: 800, height: 600 },
    camera: [
      { at: 0, cx: 100, cy: 100, zoom: 1 },
      { at: 1000, cx: 300, cy: 100, zoom: 2, easing: "linear" },
    ],
  });
}

describe("PlaybackEngine 相机插值（正交）", () => {
  it("中点：cx 线性、zoom 对数空间", () => {
    const engine = new PlaybackEngine(playableWithCamera());
    engine.seek(500);
    const cam = engine.state().camera!;
    expect(cam.cx).toBeCloseTo(200);
    expect(cam.cy).toBeCloseTo(100);
    expect(cam.zoom).toBeCloseTo(Math.SQRT2);
  });

  it("无 camera 时返回 undefined", () => {
    const raw = JSON.parse(playableWithCamera());
    delete raw.camera;
    delete raw.viewport;
    const engine = new PlaybackEngine(JSON.stringify(raw));
    expect(engine.state().camera).toBeUndefined();
  });

  it("cut 关键帧不跨边界插值", () => {
    const p = JSON.parse(playableWithCamera());
    p.camera[1].cut = true;
    const engine = new PlaybackEngine(JSON.stringify(p));
    engine.seek(500);
    const cam = engine.state().camera!;
    expect(cam.cx).toBeCloseTo(100); // 保持上一帧
    expect(cam.zoom).toBeCloseTo(1);
  });
});
