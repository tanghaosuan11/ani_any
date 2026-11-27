import { describe, expect, it } from "vitest";
import { PlayableDocumentV3Schema, type SceneDocument } from "@aniany/contracts";
import { plotRecipe } from "@aniany/components";
import { FONT_METRICS_PROFILE } from "@aniany/core";
import { compileDocument } from "../src/index";

const components = {
  schemaVersion: "component-snapshot/1" as const,
  id: "cs-slider",
  targetProfile: "web" as const,
  components: [plotRecipe()],
  contentHash: "cs-slider",
};

function plotProps(a: number) {
  return {
    kind: "cartesian",
    id: "plot-1",
    stepRef: "step-1",
    label: "y = a x²",
    xMin: -3,
    xMax: 3,
    yMin: 0,
    yMax: 6,
    curves: [{ kind: "polynomial", coefficients: [0, 0, a] }],
  };
}

function documentWith(interactions: SceneDocument["scenes"][number]["interactions"]): SceneDocument {
  return {
    schemaVersion: "2.0",
    id: "slider-doc",
    language: "zh",
    theme: { id: "classroom" },
    assets: [],
    scenes: [
      {
        id: "s1",
        layout: { template: "center" },
        nodes: [{ id: "plot-1", beatId: "b1", componentType: "plot", props: plotProps(1) }],
        beats: [{ id: "b1", narration: { text: "参数" } }],
        ...(interactions ? { interactions } : {}),
      },
    ],
  };
}

const frames = [0.5, 1, 1.5].map((value) => ({ value, props: plotProps(value) }));

const slider = {
  id: "s1-slider",
  kind: "slider" as const,
  parameter: "a",
  min: 0.5,
  max: 1.5,
  step: 0.5,
  value: 1,
  nodeId: "plot-1",
  frames,
};

function compile(document: SceneDocument) {
  return compileDocument(document, {
    themePreset: "classroom",
    measurerProfile: FONT_METRICS_PROFILE,
    layoutEngine: { id: "stack", version: "1" },
    components,
    limits: {},
    viewport: { width: 800, height: 600 },
  });
}

describe("slider 编译", () => {
  it("烘焙 path 并产出 v3", () => {
    const artifact = compile(documentWith([slider]));
    expect(artifact.ok, artifact.issues.map((issue) => issue.message).join("\n")).toBe(true);
    const playable = PlayableDocumentV3Schema.parse(JSON.parse(artifact.playable));
    expect(playable.interactions).toHaveLength(1);
    const envelope = playable.interactions![0]!;
    expect(envelope.kind).toBe("slider");
    const payload = envelope.payload as { value: number; track: { space: string; height: number } };
    expect(payload.value).toBe(1);
    expect(payload.track).toMatchObject({ space: "world", height: 44 });
    const keys = Object.keys(playable.parametric ?? {});
    expect(keys.some((key) => key.endsWith("#curve-0-0"))).toBe(true);
    const curve = playable.parametric![keys.find((key) => key.endsWith("#curve-0-0"))!]!;
    expect(curve.kind).toBe("baked");
    if (curve.kind === "baked") {
      expect(curve.parameter).toBe("a");
      expect(curve.samples.map((sample) => sample.parameter)).toEqual([0.5, 1, 1.5]);
      expect(new Set(curve.samples.map((sample) => sample.path)).size).toBe(3);
    }
    expect(playable.requires).toEqual(expect.arrayContaining(["interaction.slider", "geometry.parametric"]));
  });

  it("档位结构不一致时编译失败", () => {
    const mixed = [
      { value: 0.5, props: plotProps(0.5) },
      { value: 1, props: { kind: "numberline", id: "plot-1", stepRef: "step-1", points: [{ value: 1 }] } },
    ];
    const artifact = compile(documentWith([{ ...slider, min: 0.5, max: 1, frames: mixed }]));
    expect(artifact.ok).toBe(false);
    expect(artifact.issues.some((issue) => issue.code === "COMPILE_SLIDER_FRAMES")).toBe(true);
  });

  it("档位 props 不合法时编译失败", () => {
    const artifact = compile(documentWith([{ ...slider, min: 0.5, max: 1, frames: [{ value: 0.5, props: {} }, { value: 1, props: plotProps(1) }] }]));
    expect(artifact.ok).toBe(false);
    expect(artifact.issues.some((issue) => issue.code === "COMPILE_SLIDER_PROPS")).toBe(true);
  });

  it("烘焙档没覆盖范围时编译失败", () => {
    const artifact = compile(documentWith([{ ...slider, min: 0, max: 2, frames: [{ value: 1, props: plotProps(1) }, { value: 1.5, props: plotProps(1.5) }] }]));
    expect(artifact.ok).toBe(false);
    expect(artifact.issues.some((issue) => issue.code === "COMPILE_SLIDER_COVERAGE")).toBe(true);
  });

  it("范围不合法时编译失败", () => {
    const artifact = compile(documentWith([{ ...slider, min: 2, max: 1 }]));
    expect(artifact.ok).toBe(false);
    expect(artifact.issues.some((issue) => issue.code === "COMPILE_SLIDER_RANGE")).toBe(true);
  });
});
