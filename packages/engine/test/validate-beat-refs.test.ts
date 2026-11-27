import { describe, expect, it } from "vitest";
import type { ComponentRecipe, ComponentSnapshot, SceneDocument } from "@aniany/contracts";
import { validateDocument } from "../src/validate";

/** 声明了两个子部件的组件，和一个不声明子部件的组件。 */
const base = { version: "1", propsSchema: { parse: (input: unknown) => input }, measurementCapability: "measure.none", rendererCapabilities: ["renderer.web"], semanticCategory: "x", implements: [] };
const withParts: ComponentRecipe = { ...base, type: "panel", parts: () => [{ name: "e-a" }, { name: "e-b" }], expand: (_p, ctx) => ({ kind: "group", id: ctx.ref("root"), children: [] }) };
const plain: ComponentRecipe = { ...base, type: "plain", expand: (_p, ctx) => ({ kind: "group", id: ctx.ref("root"), children: [] }) };
const components: ComponentSnapshot = { schemaVersion: "component-snapshot/1", id: "cs", targetProfile: "web", components: [withParts, plain], contentHash: "cs" };

function doc(beat: SceneDocument["scenes"][number]["beats"][number]): SceneDocument {
  return {
    schemaVersion: "2.0",
    id: "d",
    language: "zh",
    theme: { id: "classroom" },
    assets: [],
    scenes: [{ id: "s1", layout: {}, nodes: [{ id: "p", componentType: "panel", props: {} }, { id: "q", componentType: "plain", props: {} }], beats: [beat] }],
  };
}

const refs = (beat: SceneDocument["scenes"][number]["beats"][number]) =>
  validateDocument(doc(beat), components).issues.filter((i) => i.code === "COMPILE_BEAT_REF").map((i) => i.targetRef);

describe("校验 Beat 引用（emphasis / partChanges）", () => {
  it("引用都有效时不报警告", () => {
    expect(refs({ id: "b", narration: { text: "一" }, emphasis: ["p"], partChanges: [{ part: "p#e-a", action: "show" }, { part: "q#anything", action: "show" }] })).toEqual([]);
  });

  it("坏引用只警告，不阻断", () => {
    const report = validateDocument(
      doc({ id: "b", narration: { text: "一" }, emphasis: ["ghost"], partChanges: [{ part: "p#e-x", action: "show" }, { part: "ghost#e-a", action: "show" }, { part: "p", action: "hide" }] }),
      components
    );
    expect(report.issues.filter((i) => i.code === "COMPILE_BEAT_REF").map((i) => i.targetRef)).toEqual(["ghost", "p#e-x", "ghost#e-a", "p"]);
    expect(report.issues.every((i) => i.code !== "COMPILE_BEAT_REF" || i.severity === "warning")).toBe(true);
  });
});

describe("校验部件依赖（PartSpec.dependsOn）", () => {
  it("依赖未声明部件时警告", () => {
    const graph: ComponentRecipe = {
      ...base,
      type: "graph",
      parts: () => [{ name: "e-a" }, { name: "e-b" }, { name: "r-1", dependsOn: ["e-a", "e-b"] }, { name: "r-2", dependsOn: ["e-a", "e-zzz"] }],
      expand: (_p, ctx) => ({ kind: "group", id: ctx.ref("root"), children: [] }),
    };
    const snapshot: ComponentSnapshot = { ...components, components: [graph] };
    const document: SceneDocument = { ...doc({ id: "b", narration: { text: "一" } }), scenes: [{ id: "s1", layout: {}, nodes: [{ id: "g", componentType: "graph", props: {} }], beats: [{ id: "b", narration: { text: "一" } }] }] };
    const issues = validateDocument(document, snapshot).issues.filter((i) => i.code === "COMPILE_PART_DEPENDS");
    expect(issues.map((i) => i.targetRef)).toEqual(["g#r-2"]);
  });
});

describe("部件依赖补齐（compile 通用规则）", () => {
  it("无出现指令的部件等依赖后出现", async () => {
    const { compileDocument } = await import("../src/index");
    const { FONT_METRICS_PROFILE } = await import("@aniany/core");
    const graph: ComponentRecipe = {
      ...base,
      type: "graph",
      measure: () => ({ width: 100, height: 50 }),
      parts: () => [{ name: "e-a" }, { name: "e-b" }, { name: "r-ab", dependsOn: ["e-a", "e-b"] }, { name: "r-loose", dependsOn: ["e-zzz"] }],
      expand: (_p, ctx) => ({ kind: "group", id: ctx.ref("root"), children: ["e-a", "e-b", "r-ab", "r-loose"].map((name) => ({ kind: "group" as const, id: ctx.ref(name), children: [] })) }),
    };
    const document: SceneDocument = {
      schemaVersion: "2.0",
      id: "d",
      language: "zh",
      theme: { id: "classroom" },
      assets: [],
      scenes: [{
        id: "s1",
        layout: { template: "center" },
        nodes: [{ id: "g", beatId: "b1", componentType: "graph", props: {} }],
        beats: [
          { id: "b1", narration: { text: "一。", sentences: ["一。"] }, partChanges: [{ part: "g#e-a", action: "show", sentence: 0 }] },
          { id: "b2", narration: { text: "第二句旁白稍长一些，让这一拍有足够的时间。", sentences: ["第二句旁白稍长一些，让这一拍有足够的时间。"] }, partChanges: [{ part: "g#e-b", action: "show", sentence: 0 }] },
        ],
      }],
    };
    const artifact = compileDocument(document, {
      themePreset: "classroom",
      measurerProfile: FONT_METRICS_PROFILE,
      layoutEngine: { id: "stack", version: "1" },
      components: { ...components, components: [graph] },
      limits: {},
      viewport: { width: 1920, height: 1080 },
    });
    const timeline = (JSON.parse(artifact.playable) as { timeline: Array<{ kind: string; nodeId?: string; at?: number; beatId?: string }> }).timeline;
    const showAt = (part: string) => timeline.find((e) => e.kind === "show" && e.nodeId === `s1:g#${part}`);
    expect(showAt("r-ab")!.at).toBe(showAt("e-b")!.at! + 300);
    expect(showAt("r-ab")!.beatId).toBe("b2");
    // 依赖里没有任何出现指令（e-zzz 不存在）：不补齐，跟随宿主。
    expect(showAt("r-loose")).toBeUndefined();
  });
});

describe("聚光灯（compile 通用规则）", () => {
  it("聚光灯压暗同节点其它部件", async () => {
    const { compileDocument } = await import("../src/index");
    const graph: ComponentRecipe = {
      ...base,
      type: "graph",
      measure: () => ({ width: 100, height: 50 }),
      parts: () => [{ name: "e-a" }, { name: "e-b" }, { name: "e-c" }],
      expand: (_p, ctx) => ({ kind: "group", id: ctx.ref("root"), children: ["e-a", "e-b", "e-c"].map((name) => ({ kind: "group" as const, id: ctx.ref(name), children: [] })) }),
    };
    const say = (text: string) => ({ text, sentences: [text] });
    const document: SceneDocument = {
      schemaVersion: "2.0",
      id: "d",
      language: "zh",
      theme: { id: "classroom" },
      assets: [],
      scenes: [{
        id: "s1",
        layout: { template: "center" },
        nodes: [{ id: "g", beatId: "b1", componentType: "graph", props: {} }],
        beats: [
          { id: "b1", narration: say("第一拍。"), spotlight: ["g#e-a"] },
          { id: "b2", narration: say("第二拍。"), spotlight: ["g#e-b"] },
          { id: "b3", narration: say("第三拍。") },
        ],
      }],
    };
    const settings = { themePreset: "classroom", measurerProfile: "naive-text/1", layoutEngine: { id: "stack", version: "1" }, components: { ...components, components: [graph] }, limits: {} };
    const timeline = (JSON.parse(compileDocument(document, settings).playable) as { timeline: Array<{ kind: string; nodeId?: string; beatId?: string; keyframes?: Array<{ value: number }> }> }).timeline;
    const tweens = timeline.filter((e) => e.kind === "tween" && e.nodeId?.includes("#")).map((e) => `${e.beatId}:${e.nodeId!.split("#")[1]}→${e.keyframes!.at(-1)!.value}`);
    expect([...tweens].sort()).toEqual(["b1:e-b→0.3", "b1:e-c→0.3", "b2:e-a→0.3", "b2:e-b→1", "b3:e-a→1", "b3:e-c→1"]);

    const bad = { ...document, scenes: [{ ...document.scenes[0]!, beats: [{ id: "b1", narration: say("一。"), spotlight: ["g#e-zzz", "nope#e-a"] }] }] };
    const issues = validateDocument(bad, settings.components).issues.filter((i) => i.code === "COMPILE_BEAT_REF").map((i) => i.targetRef);
    expect(issues).toEqual(["g#e-zzz", "nope#e-a"]);
  });
});

describe("部件出场效果（compile 通用规则）", () => {
  it("draw / pop 追加补间，fade 不追加", async () => {
    const { compileDocument } = await import("../src/index");
    const graph: ComponentRecipe = {
      ...base,
      type: "graph",
      measure: () => ({ width: 100, height: 50 }),
      parts: () => [{ name: "e-a", enter: "pop", origin: { x: 10, y: 20 } }, { name: "e-b" }, { name: "r-ab", enter: "draw" }],
      expand: (_p, ctx) => ({ kind: "group", id: ctx.ref("root"), children: ["e-a", "e-b", "r-ab"].map((name) => ({ kind: "group" as const, id: ctx.ref(name), children: [] })) }),
    };
    const document: SceneDocument = {
      schemaVersion: "2.0",
      id: "d",
      language: "zh",
      theme: { id: "classroom" },
      assets: [],
      scenes: [{
        id: "s1",
        layout: { template: "center" },
        nodes: [{ id: "g", beatId: "b1", componentType: "graph", props: {} }],
        beats: [{ id: "b1", narration: { text: "一句旁白。", sentences: ["一句旁白。"] }, partChanges: ["e-a", "e-b", "r-ab"].map((p) => ({ part: `g#${p}`, action: "show" as const, sentence: 0 })) }],
      }],
    };
    const settings = { themePreset: "classroom", measurerProfile: "naive-text/1", layoutEngine: { id: "stack", version: "1" }, components: { ...components, components: [graph] }, limits: {} };
    const timeline = (JSON.parse(compileDocument(document, settings).playable) as { timeline: Array<{ kind: string; nodeId?: string; property?: string; pivot?: unknown; keyframes?: Array<{ value: number; easing?: string }> }> }).timeline;
    const tweens = timeline.filter((e) => e.kind === "tween" && e.nodeId?.includes("#"));
    expect(tweens.map((e) => [e.nodeId!.split("#")[1], e.property])).toEqual([["e-a", "scale"], ["r-ab", "draw"]]);
    expect(tweens[0]).toMatchObject({ pivot: { x: 10, y: 20 }, keyframes: [{ value: 0.6 }, { value: 1, easing: "backOut" }] });
    expect(tweens[1]!.keyframes!.map((k) => k.value)).toEqual([0, 1]);
  });
});
