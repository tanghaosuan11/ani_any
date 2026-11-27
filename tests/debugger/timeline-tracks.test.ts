import { describe, expect, it } from "vitest";
import { PlaybackEngine } from "@aniany/runtime";
import { buildTracks, entrySpan } from "@aniany/debug-core";

const playable = JSON.stringify({
  schemaVersion: "playable/2",
  documentId: "doc-timeline",
  theme: { id: "classroom" },
  scene: {
    root: {
      kind: "group",
      children: [
        { kind: "leaf", id: "n1", shape: { kind: "text", runs: [{ text: "甲" }] }, paint: [] },
        { kind: "leaf", id: "n2", shape: { kind: "text", runs: [{ text: "乙" }] }, paint: [] },
      ],
    },
  },
  timeline: [
    { kind: "show", sceneId: "s", beatId: "b", nodeId: "n1", at: 200, duration: 0 },
    { kind: "move", sceneId: "s", beatId: "b", nodeId: "n1", to: { x: 10, y: 0 }, at: 500, duration: 300 },
    { kind: "show", sceneId: "s", beatId: "b", nodeId: "n2", at: 100, duration: 0 },
    { kind: "narration", sceneId: "s", beatId: "b", sentenceIndex: 0, at: 0, duration: 400, text: "第一句旁白" },
  ],
  camera: [
    { at: 0, cx: 0, cy: 0, zoom: 1 },
    { at: 1000, cx: 10, cy: 0, zoom: 2 },
  ],
  duration: 2000,
});

describe("时间轴轨道", () => {
  it("entrySpan 支持时长与关键帧", () => {
    expect(entrySpan({ at: 100, duration: 50 })).toEqual({ start: 100, end: 150 });
    expect(entrySpan({ keyframes: [{ at: 10 }, { at: 90 }, { at: 40 }] })).toEqual({ start: 10, end: 90 });
    expect(entrySpan({})).toBeUndefined();
  });

  it("按首次出现排序节点轨，旁白与相机单独成轨", () => {
    const tracks = buildTracks(new PlaybackEngine(playable));
    const labels = tracks.map((track) => track.label);
    expect(labels).toContain("n1");
    expect(labels).toContain("n2");
    expect(labels).toContain("相机");
    expect(labels).toContain("旁白");
    const nodeTracks = tracks.filter((track) => track.nodeId);
    expect(nodeTracks.map((track) => track.nodeId)).toEqual(["n2", "n1"]);
  });

  it("节点轨按 kind 分条", () => {
    const tracks = buildTracks(new PlaybackEngine(playable));
    const n1 = tracks.find((track) => track.nodeId === "n1")!;
    expect(n1.bars.map((bar) => bar.kind)).toEqual(["show", "move"]);
  });

  it("相机轨按关键帧切成区间", () => {
    const tracks = buildTracks(new PlaybackEngine(playable));
    const camera = tracks.find((track) => track.label === "相机")!;
    // 每个关键帧管辖到下一个关键帧；最后一个延伸到片尾。
    expect(camera.bars).toHaveLength(2);
    expect(camera.bars[0]?.start).toBe(0);
    expect(camera.bars[0]?.end).toBe(1000);
    expect(camera.bars[1]?.end).toBe(2000);
  });
});
