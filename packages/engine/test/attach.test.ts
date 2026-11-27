import { describe, expect, it } from "vitest";
import type { Node, Scene } from "@aniany/contracts";
import { layoutScene } from "../src/layout";
import type { Measurer } from "../src/measure";
import { buildTimeline } from "../src/timeline";

/** 宿主报两个子部件（一个跨两行）；依附节点按收到的目标框报尺寸与描边长度。 */
const measurer: Measurer = {
  profile: "test",
  measure(node: Node, options) {
    if (node.id === "host") {
      return {
        width: 300,
        height: 100,
        parts: {
          a: [{ x: 10, y: 20, width: 50, height: 20 }],
          b: [
            { x: 200, y: 20, width: 80, height: 20 },
            { x: 0, y: 50, width: 40, height: 20 },
          ],
        },
      };
    }
    const targets = options?.targets ?? [];
    return {
      width: Math.max(0, ...targets.map((r) => r.x + r.width)),
      height: Math.max(0, ...targets.map((r) => r.y + r.height)),
      ...(targets.length > 0 ? { strokeLength: 123 } : {}),
    };
  },
};

function scene(region: "board" | "content", part = "a"): Scene {
  return {
    id: "s1",
    layout: { template: "center" },
    nodes: [
      { id: "host", beatId: "b1", componentType: "host", props: {}, layoutIntent: { region } },
      { id: "mark", beatId: "b2", componentType: "mark", props: {}, layoutIntent: { attach: { node: "host", part } } },
    ],
    beats: [
      { id: "b1", narration: { text: "一" }, timeline: [] },
      { id: "b2", narration: { text: "二" }, timeline: [] },
    ],
  };
}

describe("依附节点：按宿主子部件定位", () => {
  it("不参与模板排版：宿主位置与没有依附节点时相同", () => {
    const alone: Scene = { ...scene("board"), nodes: [scene("board").nodes[0]!] };
    const host = (r: ReturnType<typeof layoutScene>) => r.nodes.find((n) => n.id === "host")!;
    expect(host(layoutScene(scene("board"), measurer))).toEqual(host(layoutScene(alone, measurer)));
  });

  it("依附框取子部件框左上角", () => {
    const result = layoutScene(scene("board", "b"), measurer);
    const host = result.nodes.find((n) => n.id === "host")!;
    const mark = result.nodes.find((n) => n.id === "mark")!;
    expect(mark).toMatchObject({ x: host.x, y: host.y + 20, width: 280, height: 50 });
    expect(result.nodeTargets["mark"]).toEqual([
      { x: 200, y: 0, width: 80, height: 20 },
      { x: 0, y: 30, width: 40, height: 20 },
    ]);
    expect(result.drawOn).toEqual({ mark: 123 });
  });

  it("宿主常驻则依附节点常驻", () => {
    expect(layoutScene(scene("board"), measurer).pinned).toEqual(["host", "mark"]);
    const plain = layoutScene(scene("content"), measurer);
    expect(plain.pinned).toEqual([]);
    expect(plain.transient).toEqual(["mark"]);
  });

  it("找不到子部件时只警告", () => {
    const result = layoutScene(scene("board", "missing"), measurer);
    expect(result.diagnostics.map((d) => [d.code, d.severity])).toEqual([["COMPILE_ATTACH_TARGET", "warning"]]);
    expect(result.nodes.find((n) => n.id === "mark")).toMatchObject({ width: 0, height: 0 });
    expect(result.drawOn).toEqual({});
  });
});

describe("描边出现（drawOn）", () => {
  it("出现时描边偏移补间到 0", () => {
    const s = scene("board");
    const layout = layoutScene(s, measurer);
    const placements = new Map(layout.nodes.map((n) => [n.id, n]));
    const timeline = buildTimeline([s], placements, undefined, new Map([["s1", { accumulate: false, pinned: layout.pinned, drawOn: layout.drawOn }]]));
    const show = timeline.entries.find((e) => e.kind === "show" && e.nodeId === "s1:mark");
    if (!show || show.kind !== "show") throw new Error("应出现");
    const tween = timeline.entries.find((e) => e.kind === "tween" && e.nodeId === "s1:mark");
    if (!tween || tween.kind !== "tween") throw new Error("应有描边补间");
    expect(tween.property).toBe("dashOffset");
    expect(tween.keyframes[0]).toMatchObject({ at: show.at, value: 123 });
    expect(tween.keyframes.at(-1)).toMatchObject({ value: 0 });
    // 宿主常驻、依附节点常驻：标注出现不会让宿主退场。
    expect(timeline.entries.some((e) => e.kind === "hide" && e.nodeId === "s1:host")).toBe(false);
  });
});

describe("强调（Beat.emphasis）：已出现的描边节点重描一次", () => {
  const emphasisScene = (): Scene => {
    const base = scene("board");
    return { ...base, beats: [...base.beats, { id: "b3", narration: { text: "三" }, timeline: [], emphasis: ["mark", "host", "ghost"] }] };
  };
  const build = (s: Scene) => {
    const layout = layoutScene(s, measurer);
    const placements = new Map(layout.nodes.map((n) => [n.id, n]));
    return buildTimeline([s], placements, undefined, new Map([["s1", { accumulate: false, pinned: layout.pinned, drawOn: layout.drawOn }]]));
  };

  it("重描已有节点，描边补间到 0", () => {
    const timeline = build(emphasisScene());
    const b3 = timeline.beatSpans.find((span) => span.beatId === "b3")!;
    const retrace = timeline.entries.flatMap((e) => (e.kind === "tween" && e.beatId === "b3" ? [e] : []));
    expect(retrace.map((e) => e.nodeId)).toEqual(["s1:mark"]);
    const tween = retrace[0]!;
    expect(tween.property).toBe("dashOffset");
    expect(tween.keyframes[0]).toMatchObject({ value: 123 });
    expect(tween.keyframes.at(-1)).toMatchObject({ value: 0 });
    expect(tween.keyframes[0]!.at).toBeGreaterThan(b3.start);
    expect(tween.keyframes.at(-1)!.at).toBeLessThanOrEqual(b3.end);
  });

  it("没有强调时输出不变", () => {
    const withEmpty = emphasisScene();
    withEmpty.beats[2] = { ...withEmpty.beats[2]!, emphasis: [] };
    const plain = emphasisScene();
    delete (plain.beats[2] as { emphasis?: string[] }).emphasis;
    expect(build(withEmpty)).toEqual(build(plain));
  });
});

describe("依附节点：展开与测量收到同一组目标框", () => {
  it("compile 把目标框交给 expand", async () => {
    const { compileDocument } = await import("../src/index");
    const { FONT_METRICS_PROFILE } = await import("@aniany/core");
    const seen: { measure?: unknown; expand?: unknown } = {};
    const base = { version: "1", propsSchema: { parse: (input: unknown) => input }, measurementCapability: "measure.none", rendererCapabilities: ["renderer.web", "group"], semanticCategory: "x" };
    const host = {
      ...base,
      type: "host",
      implements: [],
      measure: () => ({ width: 300, height: 100, parts: { a: [{ x: 10, y: 20, width: 50, height: 20 }] } }),
      expand: (_p: unknown, ctx: { ref(id: string): string }) => ({ kind: "group" as const, id: ctx.ref("root"), children: [] }),
    };
    const mark = {
      ...base,
      type: "mark",
      implements: [],
      measure: (_p: unknown, ctx?: { targets?: unknown }) => {
        seen.measure = ctx?.targets;
        return { width: 50, height: 20 };
      },
      expand: (_p: unknown, ctx: { ref(id: string): string; targets?: unknown }) => {
        seen.expand = ctx.targets;
        return { kind: "group" as const, id: ctx.ref("root"), children: [] };
      },
    };
    compileDocument(
      { schemaVersion: "2.0", id: "d", language: "zh", theme: { id: "classroom" }, assets: [], scenes: [scene("board")] },
      {
        themePreset: "classroom",
        measurerProfile: FONT_METRICS_PROFILE,
        layoutEngine: { id: "stack", version: "1" },
        components: { schemaVersion: "component-snapshot/1", id: "cs", targetProfile: "web", components: [host, mark], contentHash: "cs" },
        limits: {},
        viewport: { width: 1920, height: 1080 },
      }
    );
    expect(seen.measure).toBeDefined();
    expect(seen.expand).toEqual(seen.measure);
  });
});
