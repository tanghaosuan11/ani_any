import { describe, expect, it } from "vitest";
import type { DiagramSpec, KernelNode, SceneDocument } from "@aniany/contracts";
import { circuitDiagramRecipe } from "@aniany/components";
import { compileDocument } from "@aniany/engine";
import { PlaybackEngine } from "@aniany/runtime";

const spec: DiagramSpec = {
  canvas: { width: 400, height: 200 },
  symbols: [
    { id: "b1", ref: "battery", at: { x: 80, y: 100 } },
    { id: "r1", ref: "resistor", at: { x: 240, y: 100 } },
  ],
  connectors: [
    { id: "w1", from: { ref: "b1", pin: "a" }, to: { ref: "r1", pin: "a" }, route: "straight" },
    { id: "w2", from: { ref: "r1", pin: "b" }, to: { ref: "b1", pin: "b" }, route: "orthogonal" },
  ],
};

function doc(overrides: { connectors?: DiagramSpec["connectors"]; animations?: SceneDocument["scenes"][number]["animations"] } = {}): SceneDocument {
  const diagram: DiagramSpec = { ...spec, ...(overrides.connectors ? { connectors: overrides.connectors } : {}) };
  return {
    schemaVersion: "2.0",
    id: "doc-circuit",
    language: "zh",
    theme: { id: "classroom" },
    assets: [],
    scenes: [
      {
        id: "s1",
        layout: { template: "center" },
        nodes: [{ id: "n-b1", componentType: "diagram", props: diagram }],
        beats: [{ id: "b1", narration: { text: "看这个电路" }, timeline: [] }],
        ...(overrides.animations ? { animations: overrides.animations } : {}),
      },
    ],
  };
}

const settings = {
  themePreset: "classroom",
  measurerProfile: "naive-text/1",
  layoutEngine: { id: "stack", version: "1" },
  components: {
    schemaVersion: "component-snapshot/1",
    id: "cs",
    targetProfile: "web",
    components: [circuitDiagramRecipe()],
    contentHash: "h",
  },
  limits: {},
};

function findNode(node: KernelNode, id: string): KernelNode | undefined {
  if ((node.kind === "group" || node.kind === "leaf") && node.id === id) return node;
  if (node.kind === "group") {
    for (const child of node.children) {
      const hit = findNode(child, id);
      if (hit) return hit;
    }
  } else if (node.kind === "transform") {
    return findNode(node.child, id);
  }
  return undefined;
}

describe("电路示意图端到端（diagram → compile → runtime）", () => {
  it("编译成功，内核里出现符号 / 连线 / 标注", () => {
    const artifact = compileDocument(doc(), settings);
    expect(artifact.ok).toBe(true);
    const playable = JSON.parse(artifact.playable) as { scene: { root: KernelNode } };
    expect(findNode(playable.scene.root, "s1:n-b1#b1")?.kind).toBe("group");
    expect(findNode(playable.scene.root, "s1:n-b1#w1")?.kind).toBe("leaf");
  });

  it("组件内部部件继承节点根可见（无需逐个 show）", () => {
    const artifact = compileDocument(doc(), settings);
    const playable = JSON.parse(artifact.playable) as {
      timeline: Array<{ kind: string; nodeId: string }>;
    };
    const shows = playable.timeline.filter((e) => e.kind === "show").map((e) => e.nodeId);
    expect(shows).toContain("s1:n-b1");
    expect(shows).not.toContain("s1:n-b1#b1");

    const engine = new PlaybackEngine(artifact.playable);
    engine.seek(0);
    const eff = engine.state().effectiveOpacities;
    expect(eff.get("s1:n-b1#b1") ?? 0).toBeGreaterThan(0);
    expect(eff.get("s1:n-b1#w1") ?? 0).toBeGreaterThan(0);
  });

  it("动画可指向组件内部连线", () => {
    const artifact = compileDocument(
      doc({
        animations: [
          {
            target: { kind: "node", id: "n-b1#w1" },
            property: "dashOffset",
            keyframes: [
              { at: 0, value: 0 },
              { at: 500, value: 20 },
            ],
          },
        ],
      }),
      settings
    );
    expect(artifact.ok).toBe(true);
    const playable = JSON.parse(artifact.playable);
    const tween = (playable.timeline as Array<{ kind: string; nodeId?: string; property?: string }>).find(
      (e) => e.kind === "tween" && e.property === "dashOffset" && e.nodeId === "s1:n-b1#w1"
    );
    expect(tween).toBeDefined();

    const engine = new PlaybackEngine(artifact.playable);
    engine.seek(250);
    expect(engine.state().animated.get("s1:n-b1#w1")?.dashOffset).toBeCloseTo(10);
  });

  it("短路电路编译失败（ok=false）", () => {
    const artifact = compileDocument(
      doc({ connectors: [{ id: "w1", from: { ref: "b1", pin: "a" }, to: { ref: "b1", pin: "b" } }] }),
      settings
    );
    expect(artifact.ok).toBe(false);
    expect(artifact.issues.some((i) => i.code === "DIAGRAM_SHORT_CIRCUIT")).toBe(true);
  });
});
