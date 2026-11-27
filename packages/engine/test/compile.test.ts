import { describe, expect, it } from "vitest";
import type { ComponentSnapshot, SceneDocument } from "@aniany/contracts";
import { textRecipe } from "@aniany/contracts/testing";
import { compileDocument } from "../src/index";

const components: ComponentSnapshot = {
  schemaVersion: "component-snapshot/1",
  id: "cs-1",
  targetProfile: "web",
  components: [
    textRecipe("equation", { implements: ["visual.equation.transform"] }),
    textRecipe("text", { implements: [] }),
  ],
  contentHash: "h",
};

function doc(): SceneDocument {
  return {
    schemaVersion: "2.0",
    id: "doc-1",
    language: "zh",
    theme: { id: "classroom" },
    assets: [],
    scenes: [
      {
        id: "scene-1",
        layout: { template: "stack" },
        nodes: [
          { id: "n-1", componentType: "equation", props: { latex: "2x+3=7" } },
          { id: "n-2", componentType: "text", props: { text: "两边同时减去 3" } },
        ],
        beats: [{ id: "b-1", narration: { text: "看这个方程" }, timeline: [] }],
      },
    ],
  };
}

describe("确定性编译", () => {
  it("产出合法的 CompiledArtifact", () => {
    const artifact = compileDocument(doc(), {
      themePreset: "classroom",
      measurerProfile: "naive-text/1",
      layoutEngine: { id: "stack", version: "1" },
      components,
      limits: {},
    });
    expect(artifact.schemaVersion).toBe("compiled-artifact/3");
    expect(artifact.ok).toBe(true);
    expect(JSON.parse(artifact.playable).timeline.length).toBeGreaterThan(0);
  });

  it("subtitle=false 只隐藏字幕，保留旁白文本", () => {
    const d = doc();
    d.scenes[0]!.beats[0] = { ...d.scenes[0]!.beats[0]!, subtitle: false };
    const artifact = compileDocument(d, {
      themePreset: "classroom",
      measurerProfile: "naive-text/1",
      layoutEngine: { id: "stack", version: "1" },
      components,
      limits: {},
    });
    const narration = (JSON.parse(artifact.playable).timeline as Array<{ kind: string; text?: string; subtitle?: boolean }>).filter(
      (entry) => entry.kind === "narration"
    );
    expect(narration[0]).toMatchObject({ text: "看这个方程", subtitle: false });
  });

  it("确定性：同输入同输出", () => {
    const settings = {
      themePreset: "classroom",
      measurerProfile: "naive-text/1",
      layoutEngine: { id: "stack", version: "1" },
      components,
      limits: {},
    };
    const a = compileDocument(doc(), settings);
    const b = compileDocument(doc(), settings);
    expect(a.artifactHash).toBe(b.artifactHash);
  });

  it("未知组件类型导致 ok=false", () => {
    const bad = doc();
    bad.scenes[0]!.nodes.push({ id: "n-3", componentType: "unknown", props: {} });
    const artifact = compileDocument(bad, {
      themePreset: "classroom",
      measurerProfile: "naive-text/1",
      layoutEngine: { id: "stack", version: "1" },
      components,
      limits: {},
    });
    expect(artifact.ok).toBe(false);
    expect(artifact.issues.some((i) => i.severity === "error")).toBe(true);
  });

  it("limits 缺省时画布跟随视口", () => {
    const d = doc();
    d.scenes[0]!.layout = { template: "center" };
    d.scenes[0]!.nodes = [
      { id: "n-long", componentType: "text", props: { text: "这是一段很长的解释文字。".repeat(5) } },
    ];
    const artifact = compileDocument(d, {
      themePreset: "classroom",
      measurerProfile: "font-metrics/2@20px",
      layoutEngine: { id: "stack", version: "1" },
      components,
      limits: {},
      viewport: { width: 1920, height: 1080 },
    });
    expect(artifact.ok).toBe(true);
    expect(artifact.issues.some((i) => i.code === "COMPILE_LAYOUT")).toBe(false);
    expect(JSON.parse(artifact.playable).viewport).toEqual({ width: 1920, height: 1080 });
  });

  it("幕画布大于视口时带相机", () => {
    const d = doc();
    d.scenes[0]!.layout = { template: "center", canvas: { width: 1600, height: 600 } };
    const artifact = compileDocument(d, {
      themePreset: "classroom",
      measurerProfile: "naive-text/1",
      layoutEngine: { id: "stack", version: "1" },
      components,
      limits: {},
    });
    const playable = JSON.parse(artifact.playable);
    expect(playable.viewport).toEqual({ width: 800, height: 600 });
    expect(playable.camera?.length).toBeGreaterThanOrEqual(1);
    expect(playable.camera[0].zoom).toBeCloseTo(0.5);
    expect(artifact.ok).toBe(true);
  });
});
