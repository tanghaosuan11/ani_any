import { describe, expect, it } from "vitest";
import type { SceneDocument } from "@aniany/contracts";
import { mechanicsDiagram, mechanicsRecipe } from "@aniany/components";
import { compileDocument } from "@aniany/engine";
import { bakeMotionTracks, bakeScaleTrack, simulateRolling } from "@aniany/figures";
import { PlaybackEngine } from "@aniany/runtime";

const spec = mechanicsDiagram({
  width: 400,
  height: 240,
  wheel: { id: "wheel", at: { x: 120, y: 180 } },
  forces: [{ id: "f1", at: { x: 120, y: 180 }, angle: -90, magnitude: 1 }],
});

const samples = simulateRolling({ radius: 18, velocity: 120, duration: 1000, dt: 100 });
const animations = [
  ...bakeMotionTracks({ nodeId: "n-b1#wheel", samples, pivot: { x: 0, y: 0 } }),
  bakeScaleTrack("n-b1#f1", 0, 1.5, 0, 1000),
];

const doc: SceneDocument = {
  schemaVersion: "2.0",
  id: "doc-physics",
  language: "zh",
  theme: { id: "classroom" },
  assets: [],
  scenes: [
    {
      id: "s1",
      layout: { template: "center" },
      nodes: [{ id: "n-b1", componentType: "diagram", props: spec }],
      beats: [{ id: "b1", narration: { text: "滚轮在水平面上滚动，同时受到一个向上的力。" }, timeline: [] }],
      animations,
    },
  ],
};

const settings = {
  themePreset: "classroom",
  measurerProfile: "naive-text/1",
  layoutEngine: { id: "stack", version: "1" },
  components: {
    schemaVersion: "component-snapshot/1",
    id: "cs",
    targetProfile: "web",
    components: [mechanicsRecipe()],
    contentHash: "h",
  },
  limits: {},
};

describe("物理烘焙 → playable 端到端", () => {
  it("滚轮与受力都由物理采样驱动", () => {
    const artifact = compileDocument(doc, settings);
    expect(artifact.ok).toBe(true);

    const engine = new PlaybackEngine(artifact.playable);
    engine.seek(500);

    const wheel = engine.state().animated.get("s1:n-b1#wheel")!;
    expect(wheel.translate!.x).toBeCloseTo(60);
    expect(wheel.translate!.y).toBeCloseTo(0);
    expect(wheel.rotate).toBeCloseTo((60 / 18) * (180 / Math.PI));

    const force = engine.state().animated.get("s1:n-b1#f1")!;
    expect(force.scale).toBeCloseTo(0.75);
  });

  it("内部符号继承节点根可见；编译确定性", () => {
    const a = compileDocument(doc, settings);
    const b = compileDocument(doc, settings);
    expect(a.artifactHash).toBe(b.artifactHash);

    const playable = JSON.parse(a.playable) as { timeline: Array<{ kind: string; nodeId: string }> };
    const engine = new PlaybackEngine(a.playable);
    engine.seek(0);
    const eff = engine.state().effectiveOpacities;
    expect(eff.get("s1:n-b1#wheel") ?? 0).toBeGreaterThan(0);
    expect(eff.get("s1:n-b1#f1") ?? 0).toBeGreaterThan(0);
  });
});
