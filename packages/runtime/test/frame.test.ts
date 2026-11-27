import { describe, expect, it } from "vitest";
import { PlaybackEngine, animationTargets, buildFrame, nodeOpacity, ownTransform, targetTransform, wrapperTransform } from "../src/index";

const at = { sceneId: "s1", beatId: "b1" };
const text = (id: string) => ({ kind: "leaf", id, shape: { kind: "text", runs: [{ text: id }] }, paint: [] });

function engineOf(doc: Record<string, unknown>): PlaybackEngine {
  return new PlaybackEngine(
    JSON.stringify({ schemaVersion: "playable/2", documentId: "doc", theme: { id: "classroom" }, timeline: [], duration: 1000, ...doc })
  );
}

describe("逐帧计划（与平台无关）", () => {
  it("transform 包装优先，两层都收集", () => {
    const targets = animationTargets([
      {
        kind: "group",
        id: "g",
        children: [{ kind: "transform", matrix: { a: 0, b: 1, c: -1, d: 0, e: 10, f: 20 }, child: text("n1") }, text("n2")],
      } as never,
      { kind: "group", children: [text("ui1")] } as never,
    ]);
    expect(targets.get("n1")).toEqual({ a: 0, b: 1, c: -1, d: 0, e: 10, f: 20 });
    expect(targets.get("n2")).toEqual({ a: 1, b: 0, c: 0, d: 1, e: 0, f: 0 });
    expect([...targets.keys()]).toEqual(["g", "n1", "n2", "ui1"]);
  });

  it("move 只改平移，保留旋转", () => {
    const engine = engineOf({
      scene: { root: { kind: "group", children: [{ kind: "transform", matrix: { a: 0, b: 1, c: -1, d: 0, e: 10, f: 20 }, child: text("n1") }] } },
      timeline: [{ kind: "move", ...at, nodeId: "n1", to: { x: 110, y: 20 }, at: 0, duration: 100 }],
    });
    engine.seek(50);
    expect(targetTransform(buildFrame(engine), "n1")).toEqual({ a: 0, b: 1, c: -1, d: 0, e: 60, f: 20 });
  });

  it("rotate 绕 pivot，无动画保基础", () => {
    const engine = engineOf({
      scene: { root: { kind: "group", children: [text("n1"), text("n2")] } },
      timeline: [{ kind: "tween", ...at, nodeId: "n1", property: "rotate", pivot: { x: 5, y: 5 }, keyframes: [{ at: 0, value: 180 }] }],
    });
    const frame = buildFrame(engine);
    const m = targetTransform(frame, "n1")!;
    expect(m.a).toBeCloseTo(-1);
    expect(m.e).toBeCloseTo(10);
    expect(m.f).toBeCloseTo(10);
    expect(targetTransform(frame, "n2")).toEqual({ a: 1, b: 0, c: 0, d: 1, e: 0, f: 0 });
  });

  it("opacity 相乘，缺一则取另一个", () => {
    const engine = engineOf({
      scene: { root: { kind: "group", children: [text("both"), text("tween"), text("show"), text("none")] } },
      timeline: [
        { kind: "show", ...at, nodeId: "both", at: 0, duration: 0 },
        { kind: "tween", ...at, nodeId: "both", property: "opacity", keyframes: [{ at: 0, value: 0.5 }] },
        { kind: "tween", ...at, nodeId: "tween", property: "opacity", keyframes: [{ at: 0, value: 0.3 }] },
        { kind: "show", ...at, nodeId: "show", at: 0, duration: 0 },
      ],
    });
    const { nodes } = buildFrame(engine);
    expect(nodes.get("both")?.opacity).toBe(0.5);
    expect(nodes.get("tween")?.opacity).toBe(0.3);
    expect(nodes.get("show")?.opacity).toBe(1);
    expect(nodes.has("none")).toBe(false);
  });

  it("编组静态 opacity 与时间轴相乘", () => {
    const engine = engineOf({
      scene: {
        root: {
          kind: "group",
          children: [
            { kind: "group", id: "shown", opacity: 0.5, children: [text("shown#a")] },
            { kind: "group", id: "still", opacity: 0.4, children: [] },
          ],
        },
      },
      timeline: [
        { kind: "show", ...at, nodeId: "shown", at: 0, duration: 0 },
        { kind: "tween", ...at, nodeId: "shown", property: "opacity", keyframes: [{ at: 0, value: 0.5 }] },
      ],
    });
    const { nodes } = buildFrame(engine);
    expect(nodes.get("shown")?.opacity).toBe(0.25);
    expect(nodes.get("still")?.opacity).toBe(0.4);
    const effective = engine.state().effectiveOpacities;
    expect(effective.get("shown#a")).toBe(0.5);
    expect(effective.get("still")).toBe(0.4);
  });

  it("高亮进节点属性，多条取第一", () => {
    const engine = engineOf({
      scene: { root: { kind: "group", children: [text("n1")] } },
      timeline: [
        { kind: "tween", ...at, nodeId: "n1", property: "draw", keyframes: [{ at: 0, value: 0 }, { at: 1000, value: 1 }] },
        { kind: "tween", ...at, nodeId: "n1", property: "dashOffset", keyframes: [{ at: 0, value: 20 }] },
        { kind: "highlight", ...at, nodeId: "n1", style: "box", at: 0, duration: 1000 },
        { kind: "highlight", ...at, nodeId: "n1", style: "fill", at: 0, duration: 1000 },
      ],
    });
    engine.seek(250);
    const node = buildFrame(engine).nodes.get("n1")!;
    expect(node.draw).toBeCloseTo(0.25);
    expect(node.dashOffset).toBe(20);
    expect(node.highlight).toBe("box");
  });

  it("相机把视口中心对准 (cx, cy)", () => {
    const withCamera = engineOf({
      scene: { root: { kind: "group", children: [] } },
      viewport: { width: 800, height: 600 },
      camera: [{ at: 0, cx: 400, cy: 300, zoom: 2 }],
    });
    expect(buildFrame(withCamera).camera).toEqual({ a: 2, b: 0, c: 0, d: 2, e: -400, f: -300 });
    expect(buildFrame(engineOf({ scene: { root: { kind: "group", children: [] } } })).camera).toBeUndefined();
  });
});

describe("矩阵归属：包装 / 自身互斥", () => {
  it("矩阵只在 wrapper，不二次作用", () => {
    const engine = engineOf({
      scene: { root: { kind: "group", children: [{ kind: "transform", matrix: { a: 0, b: 1, c: -1, d: 0, e: 10, f: 20 }, child: text("n1") }] } },
    });
    const frame = buildFrame(engine);
    expect(frame.wrapper.get("n1")).toEqual({ a: 0, b: 1, c: -1, d: 0, e: 10, f: 20 });
    expect(frame.self.has("n1")).toBe(false);
    expect(wrapperTransform(frame, "n1")).toEqual(frame.wrapper.get("n1"));
    expect(ownTransform(frame, "n1", true)).toBeUndefined();
  });

  it("没有包装的节点矩阵只在 self", () => {
    const engine = engineOf({ scene: { root: { kind: "group", children: [text("n1")] } } });
    const frame = buildFrame(engine);
    expect(frame.self.get("n1")).toEqual({ a: 1, b: 0, c: 0, d: 1, e: 0, f: 0 });
    expect(frame.wrapper.has("n1")).toBe(false);
    expect(ownTransform(frame, "n1", false)).toEqual(frame.self.get("n1"));
    expect(wrapperTransform(frame, "n1")).toBeUndefined();
  });
});

describe("节点不透明度", () => {
  it("有 id 取 FramePlan，否则取内核", () => {
    const engine = engineOf({
      scene: { root: { kind: "group", children: [{ kind: "group", id: "g1", opacity: 0.5, children: [] }, { kind: "group", opacity: 0.3, children: [] }] } },
    });
    const frame = buildFrame(engine);
    expect(nodeOpacity(frame, { id: "g1" })).toBe(0.5);
    expect(nodeOpacity(frame, { opacity: 0.3 })).toBe(0.3);
    expect(nodeOpacity(frame, { id: "nope" })).toBeUndefined();
  });
});

describe("播放头", () => {
  it("tick 推进、seek 夹在片长内", () => {
    const engine = engineOf({ scene: { root: { kind: "group", children: [] } } });
    engine.tick(120);
    expect(engine.position).toBe(120);
    engine.seek(9999);
    expect(engine.position).toBe(1000);
    engine.seek(-5);
    expect(engine.position).toBe(0);
  });
});
