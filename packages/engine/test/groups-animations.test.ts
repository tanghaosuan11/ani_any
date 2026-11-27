import { describe, expect, it } from "vitest";
import type { ComponentRecipe, ComponentSnapshot, KernelNode, Scene, SceneDocument, TimelineEntry } from "@aniany/contracts";
import { textRecipe } from "@aniany/contracts/testing";
import { buildTimeline, compileDocument, expandScene, validateDocument } from "../src/index";

const recipes = [textRecipe("text", { implements: ["visual.text"] })];

function components(list: ComponentRecipe[] = recipes): ComponentSnapshot {
  return { schemaVersion: "component-snapshot/1", id: "cs", targetProfile: "web", components: list, contentHash: "h" };
}

function scene(extra: Partial<Scene> = {}): Scene {
  return {
    id: "s1",
    layout: { template: "center" },
    nodes: [
      { id: "n1", componentType: "text", props: { text: "甲" } },
      { id: "n2", componentType: "text", props: { text: "乙" } },
    ],
    beats: [{ id: "b1", narration: { text: "一" }, timeline: [] }],
    ...extra,
  };
}

function findGroup(node: KernelNode, id: string): KernelNode | undefined {
  if ((node.kind === "group" || node.kind === "leaf") && node.id === id) return node;
  if (node.kind === "group") {
    for (const child of node.children) {
      const hit = findGroup(child, id);
      if (hit) return hit;
    }
  } else if (node.kind === "transform") {
    return findGroup(node.child, id);
  }
  return undefined;
}

describe("场景级编组（跨节点整体动画）", () => {
  it("成员包进 identity group", () => {
    const doc: SceneDocument = {
      schemaVersion: "2.0",
      id: "doc",
      language: "zh",
      theme: { id: "classroom" },
      assets: [],
      scenes: [
        {
          ...scene({ groups: [{ id: "g1", nodeIds: ["n1", "n2"] }] }),
        },
      ],
    };
    const placements = new Map([
      ["n1", { id: "n1", x: 10, y: 20, width: 40, height: 20 }],
      ["n2", { id: "n2", x: 100, y: 20, width: 40, height: 20 }],
    ]);
    const tree = expandScene({ document: doc, recipes, placements });
    const group = findGroup(tree, "scene:s1:group:g1");
    expect(group).toBeDefined();
    expect(group!.kind).toBe("group");
    if (group!.kind === "group") {
      expect(group!.children).toHaveLength(2);
      expect(group!.children.every((c) => c.kind === "transform")).toBe(true);
    }
  });

  it("编组结构继承场景可见（不单独 show）", () => {
    const { entries } = buildTimeline([scene({ groups: [{ id: "g1", nodeIds: ["n1"] }] })], new Map());
    expect(entries.some((e) => e.kind === "show" && e.nodeId === "scene:s1:group:g1")).toBe(false);
  });

  it("group 目标映射到内核 id", () => {
    const { entries } = buildTimeline(
      [
        scene({
          groups: [{ id: "g1", nodeIds: ["n1"] }],
          animations: [
            {
              target: { kind: "group", id: "g1" },
              property: "translate",
              keyframes: [
                { at: 0, value: { x: 0, y: 0 } },
                { at: 100, value: { x: 10, y: 0 } },
              ],
            },
          ],
        }),
      ],
      new Map()
    );
    const tween = entries.find((e): e is Extract<TimelineEntry, { kind: "tween" }> => e.kind === "tween")!;
    expect(tween.nodeId).toBe("scene:s1:group:g1");
  });
});

describe("组件级测量钩子", () => {
  it("recipe.measure 覆盖全局测量", () => {
    const sized: ComponentRecipe = {
      ...textRecipe("box", { implements: ["visual.text"] }),
      measure: () => ({ width: 333, height: 77 }),
    };
    const doc: SceneDocument = {
      schemaVersion: "2.0",
      id: "doc",
      language: "zh",
      theme: { id: "classroom" },
      assets: [],
      scenes: [
        {
          id: "s1",
          layout: { template: "center" },
          nodes: [{ id: "n1", componentType: "box", props: { text: "x" } }],
          beats: [{ id: "b1", narration: { text: "一" }, timeline: [] }],
        },
      ],
    };
    const artifact = compileDocument(doc, {
      themePreset: "classroom",
      measurerProfile: "naive-text/1",
      layoutEngine: { id: "stack", version: "1" },
      components: components([sized]),
      limits: {},
    });
    const playable = JSON.parse(artifact.playable) as { scene: { root: KernelNode } };
    const placement = findTransformFor(playable.scene.root, "s1:n1");
    expect(placement).toBeDefined();
    // center + 安全区（top=36,bottom=84,left/right=48）：x = 48+round((704-333)/2)=234，
    // y = 36+round((480-77)/2)=238。
    expect(placement!.matrix.e).toBe(234);
    expect(placement!.matrix.f).toBe(238);
  });
});

function findTransformFor(node: KernelNode, childId: string): Extract<KernelNode, { kind: "transform" }> | undefined {
  if (node.kind === "transform") {
    const id = (node.child as { id?: string }).id;
    if (id === childId) return node;
    return findTransformFor(node.child, childId);
  }
  if (node.kind === "group") {
    for (const child of node.children) {
      const hit = findTransformFor(child, childId);
      if (hit) return hit;
    }
  }
  return undefined;
}

describe("场景级补间轨道 → playable tween", () => {
  it("相对场景起点的时间被加上全局偏移", () => {
    const first: Scene = scene({ id: "s1", beats: [{ id: "b1", narration: { text: "一二三" }, timeline: [] }] });
    const second: Scene = scene({
      id: "s2",
      nodes: [{ id: "n1", componentType: "text", props: { text: "丙" } }],
      beats: [{ id: "b2", narration: { text: "四" }, timeline: [] }],
      animations: [
        {
          target: { kind: "node", id: "n1" },
          property: "translate",
          keyframes: [
            { at: 0, value: { x: 0, y: 0 } },
            { at: 100, value: { x: 50, y: 0 } },
          ],
        },
      ],
    });
    const { entries, sceneSpans } = buildTimeline([first, second], new Map());
    const tween = entries.find((e): e is Extract<TimelineEntry, { kind: "tween" }> => e.kind === "tween")!;
    expect(tween.nodeId).toBe("s2:n1");
    expect(sceneSpans[1]!.start).toBeGreaterThan(0);
    expect(tween.keyframes[0]!.at).toBe(sceneSpans[1]!.start);
    expect(tween.keyframes[1]!.at).toBe(sceneSpans[1]!.start + 100);
  });
});

describe("validateDocument：编组 / 动画 / props", () => {
  const doc = (scenes: Scene[]): SceneDocument => ({
    schemaVersion: "2.0",
    id: "doc",
    language: "zh",
    theme: { id: "classroom" },
    assets: [],
    scenes,
  });

  it("编组引用不存在的节点 → error", () => {
    const report = validateDocument(doc([scene({ groups: [{ id: "g1", nodeIds: ["ghost"] }] })]), components());
    expect(report.ok).toBe(false);
    expect(report.issues.some((i) => i.message.includes("不存在的节点"))).toBe(true);
  });

  it("同一节点重复入组 → error", () => {
    const report = validateDocument(
      doc([scene({ groups: [{ id: "g1", nodeIds: ["n1"] }, { id: "g2", nodeIds: ["n1"] }] })]),
      components()
    );
    expect(report.ok).toBe(false);
    expect(report.issues.some((i) => i.message.includes("重复入组"))).toBe(true);
  });

  it("动画目标不存在 / 关键帧时间倒序 → error", () => {
    const report = validateDocument(
      doc([
        scene({
          animations: [
            {
              target: { kind: "node", id: "ghost" },
              property: "opacity",
              keyframes: [
                { at: 100, value: 1 },
                { at: 50, value: 0 },
              ],
            },
          ],
        }),
      ]),
      components()
    );
    expect(report.ok).toBe(false);
    expect(report.issues.some((i) => i.message.includes("动画目标不存在"))).toBe(true);
    expect(report.issues.some((i) => i.message.includes("单调递增"))).toBe(true);
  });

  it("translate / rotate 值类型错误", () => {
    const report = validateDocument(
      doc([
        scene({
          animations: [
            { target: { kind: "node", id: "n1" }, property: "translate", keyframes: [{ at: 0, value: 1 }] },
            { target: { kind: "node", id: "n1" }, property: "rotate", keyframes: [{ at: 0, value: { x: 1, y: 2 } }] },
          ],
        }),
      ]),
      components()
    );
    expect(report.ok).toBe(false);
    expect(report.issues.filter((i) => i.message.includes("值类型不匹配"))).toHaveLength(2);
  });

  it("propsSchema 失败记 error", () => {
    const strict: ComponentRecipe = {
      ...textRecipe("strict", { implements: ["visual.text"] }),
      propsSchema: {
        parse() {
          throw new Error("bad props");
        },
      },
    };
    const report = validateDocument(
      doc([
        {
          id: "s1",
          layout: { template: "center" },
          nodes: [{ id: "n1", componentType: "strict", props: {} }],
          beats: [{ id: "b1", narration: { text: "一" }, timeline: [] }],
        },
      ]),
      components([strict])
    );
    expect(report.ok).toBe(false);
    expect(report.issues.some((i) => i.message.includes("props 不合法"))).toBe(true);
  });
});
