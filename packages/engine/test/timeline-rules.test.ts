import { describe, expect, it } from "vitest";
import type { Node, Scene, TimelineEntry } from "@aniany/contracts";
import type { PlacedNode } from "../src/layout";
import { contentOverlapDiagnostics } from "../src/timeline-rules";

interface NodeSpec {
  id: string;
  region?: "content" | "title" | "board" | "overlay" | "aside";
  attach?: { node: string; part: string };
}

const scene = (specs: NodeSpec[]): Scene =>
  ({
    id: "s1",
    layout: { template: "center" },
    beats: [],
    nodes: specs.map((spec) => {
      const layoutIntent = {
        ...(spec.region ? { region: spec.region } : {}),
        ...(spec.attach ? { attach: spec.attach } : {}),
      };
      return { id: spec.id, componentType: "text", props: {}, ...(Object.keys(layoutIntent).length > 0 ? { layoutIntent } : {}) } as Node;
    }),
  }) as Scene;

const box = (id: string, x = 0, y = 0, width = 100, height = 100): PlacedNode => ({ id, x, y, width, height });

const show = (nodeId: string, at: number): TimelineEntry => ({ kind: "show", sceneId: "s1", beatId: "b", nodeId, at, duration: 100 });
const hide = (nodeId: string, at: number): TimelineEntry => ({ kind: "hide", sceneId: "s1", beatId: "b", nodeId, at });

function run(specs: NodeSpec[], nodes: PlacedNode[], entries: TimelineEntry[]): string[] {
  const diagnostics = contentOverlapDiagnostics([scene(specs)], new Map([["s1", nodes]]), entries, new Map([["s1", 2000]]));
  return diagnostics.map((item) => item.code);
}

describe("同时可见的重叠", () => {
  it("同框重叠会报", () => {
    expect(run([{ id: "a" }, { id: "b" }], [box("a"), box("b")], [show("a", 0), show("b", 0)])).toEqual(["COMPILE_OVERLAP"]);
  });

  it("分镜替换不算重叠", () => {
    expect(run([{ id: "a" }, { id: "b" }], [box("a"), box("b")], [show("a", 0), hide("a", 1000), show("b", 1000)])).toEqual([]);
  });

  it("交叉淡入不算重叠", () => {
    expect(run([{ id: "a" }, { id: "b" }], [box("a"), box("b")], [show("a", 0), show("b", 950), hide("a", 1050)])).toEqual([]);
  });

  it("错开位置不报", () => {
    expect(run([{ id: "a" }, { id: "b" }], [box("a"), box("b", 200)], [show("a", 0), show("b", 0)])).toEqual([]);
  });
});

describe("不参与的对象", () => {
  it("依附节点允许压住宿主", () => {
    expect(run([{ id: "a" }, { id: "b", attach: { node: "a", part: "p" } }], [box("a"), box("b")], [show("a", 0), show("b", 0)])).toEqual([]);
  });

  it("浮层允许压在题板上", () => {
    expect(run([{ id: "a", region: "board" }, { id: "b", region: "overlay" }], [box("a"), box("b")], [show("a", 0), show("b", 0)])).toEqual([]);
  });

  it("浮层压正文会报", () => {
    expect(run([{ id: "a" }, { id: "b", region: "overlay" }], [box("a"), box("b")], [show("a", 0), show("b", 0)])).toEqual(["COMPILE_OVERLAP"]);
  });

  it("浮层之间互不参与", () => {
    expect(run([{ id: "a", region: "overlay" }, { id: "b", region: "overlay" }], [box("a"), box("b")], [show("a", 0), show("b", 0)])).toEqual([]);
  });
});
