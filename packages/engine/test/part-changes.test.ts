import { describe, expect, it } from "vitest";
import type { Scene } from "@aniany/contracts";
import { buildTimeline } from "../src/timeline";

const scene: Scene = {
  id: "s1",
  layout: { template: "center" },
  nodes: [{ id: "host", beatId: "b1", componentType: "host", props: {} }],
  beats: [
    {
      id: "b1",
      narration: { text: "第一句。第二句。", sentences: ["第一句。", "第二句。"] },
      timeline: [],
      partChanges: [
        { part: "host#a", action: "show" },
        { part: "host#b", action: "show", sentence: 1 },
        { part: "host#c", action: "show", sentence: 1 },
        { part: "host#a", action: "hide", sentence: 9 },
      ],
    },
  ],
};

describe("子部件变化（Beat.partChanges）", () => {
  it("部件按句开始出现，同句内错开", () => {
    const timeline = buildTimeline([scene], new Map());
    const sentences = timeline.entries.flatMap((e) => (e.kind === "narration" ? [e.at] : []));
    const at = (kind: "show" | "hide", nodeId: string) =>
      timeline.entries.flatMap((e) => (e.kind === kind && e.nodeId === nodeId ? [e.at] : []))[0];
    expect(at("show", "s1:host#a")).toBe(sentences[0]! + 200);
    expect(at("show", "s1:host#b")).toBe(sentences[1]! + 200);
    expect(at("show", "s1:host#c")).toBe(sentences[1]! + 200 + 450);
    expect(at("hide", "s1:host#a")).toBe(sentences[1]! + 200 + 2 * 450);
    const beat = timeline.beatSpans[0]!;
    expect(beat.end).toBeGreaterThanOrEqual(at("hide", "s1:host#a")! + 300);
  });

  it("同组同时出现，组间按序间隔", () => {
    const grouped: Scene = {
      ...scene,
      beats: [
        {
          ...scene.beats[0]!,
          narration: { text: "只有一句。", sentences: ["只有一句。"] },
          partChanges: [
            { part: "host#a", action: "show", group: 0 },
            { part: "host#b", action: "show", group: 0 },
            { part: "host#c", action: "show", group: 2 },
            { part: "host#d", action: "show", group: 1 },
          ],
        },
      ],
    };
    const timeline = buildTimeline([grouped], new Map());
    const start = timeline.entries.find((e) => e.kind === "narration")!.at;
    const at = (nodeId: string) => (timeline.entries.find((e) => e.kind === "show" && e.nodeId === nodeId) as { at: number }).at;
    expect([at("s1:host#a"), at("s1:host#b"), at("s1:host#d"), at("s1:host#c")]).toEqual([start + 200, start + 200, start + 200 + 1400, start + 200 + 2800]);
    expect(timeline.beatSpans[0]!.end).toBeGreaterThanOrEqual(at("s1:host#c") + 300);
  });

  it("没有子部件变化时输出不变", () => {
    const plain: Scene = { ...scene, beats: [{ ...scene.beats[0]!, partChanges: undefined }] };
    const empty: Scene = { ...scene, beats: [{ ...scene.beats[0]!, partChanges: [] }] };
    expect(buildTimeline([empty], new Map())).toEqual(buildTimeline([plain], new Map()));
  });
});
