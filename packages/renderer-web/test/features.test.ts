import { describe, expect, it } from "vitest";
import {
  EasingSchema,
  PaintSchema,
  INTERACTION_REGISTRY,
  ShapeSchema,
  TimelineEntrySchema,
  TweenPropertySchema,
  playableFeatures,
  type PlayableDocument,
} from "@aniany/contracts";
import { WEB_PLAYER_FEATURES, unsupportedFeatures } from "../src/index";

/** 从合同的 Schema 枚举出所有可能出现的特性名（合同新增取值时自动纳入）。 */
function contractFeatures(): string[] {
  const kinds = (options: readonly { shape: { kind: { value: unknown } } }[]) => options.map((o) => String(o.shape.kind.value));
  const timeline = TimelineEntrySchema.options as unknown as Array<{ shape: { kind: { value: string }; style?: { options: string[] } } }>;
  const highlight = timeline.find((o) => o.shape.kind.value === "highlight")!.shape.style!.options;
  return [
    ...kinds(timeline).map((k) => `timeline.${k}`),
    ...TweenPropertySchema.options.map((p) => `tween.${p}`),
    ...EasingSchema.options.map((e) => `easing.${e}`),
    ...highlight.map((h) => `highlight.${h}`),
    ...kinds(ShapeSchema.options as never).map((k) => `shape.${k}`),
    ...kinds(PaintSchema.options as never).map((k) => `paint.${k}`),
    ...INTERACTION_REGISTRY.descriptors.map((descriptor) => descriptor.feature),
    "camera",
    "ui.layer",
  ];
}

describe("播放能力声明", () => {
  it("Web 播放端登记了合同里的全部取值", () => {
    const missing = contractFeatures().filter((feature) => !WEB_PLAYER_FEATURES.includes(feature));
    expect(missing).toEqual([]);
  });

  it("按实际用到的内容推出需要的特性（去重、排序）", () => {
    const doc: Omit<PlayableDocument, "requires"> = {
      schemaVersion: "playable/2",
      documentId: "d",
      theme: { id: "classroom" },
      scene: {
        root: {
          kind: "group",
          children: [{ kind: "leaf", id: "s:n", shape: { kind: "path", d: "M0 0 L1 1" }, paint: [{ kind: "stroke", token: "line.strong" }] }],
        },
      },
      timeline: [
        { kind: "show", sceneId: "s", beatId: "b", nodeId: "s:n", at: 0, duration: 1 },
        { kind: "tween", sceneId: "s", beatId: "b", nodeId: "s:n", property: "draw", keyframes: [{ at: 0, value: 0 }, { at: 1, value: 1, easing: "backOut" }] },
      ],
      duration: 1,
    };
    expect(playableFeatures(doc)).toEqual(["easing.backOut", "paint.stroke", "shape.path", "timeline.show", "timeline.tween", "tween.draw"]);
  });

  it("状态层声明 interaction.states", () => {
    const doc = {
      schemaVersion: "playable/3" as const,
      documentId: "d",
      theme: { id: "classroom" },
      scene: { root: { kind: "group" as const, children: [] } },
      timeline: [],
      duration: 1,
      interactions: [
        {
          id: "c",
          kind: "choice",
          schemaVersion: "choice/1",
          feature: "interaction.choice",
          payload: { options: [{ id: "a", correct: true, hitArea: { x: 0, y: 0, width: 10, height: 10, space: "world" }, states: { selected: "s", correct: "c", wrong: "w" } }] },
        },
      ],
    };
    expect(playableFeatures(doc)).toContain("interaction.states");
  });

  it("缺特性只列出来，旧数据视为无要求", () => {
    expect(unsupportedFeatures({ requires: ["tween.draw", "tween.future"] })).toEqual(["tween.future"]);
    expect(unsupportedFeatures({})).toEqual([]);
  });
});
