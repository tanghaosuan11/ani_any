import { describe, expect, it } from "vitest";
import type { ComponentRecipe, ComponentSnapshot, KernelNode, SceneDocument } from "@aniany/contracts";
import { textRecipe } from "@aniany/contracts/testing";
import { bicycleRecipe, circuitDiagramRecipe, mechanicsRecipe } from "@aniany/components";
import { compileDocument } from "@aniany/engine";
import { PlaybackEngine } from "@aniany/runtime";
import { diagramGoldenCases, type DiagramGoldenCase } from "./fixtures/golden";

function recipeFor(kind: DiagramGoldenCase["kind"]): ComponentRecipe {
  if (kind === "circuit") return circuitDiagramRecipe();
  if (kind === "mechanics") return mechanicsRecipe();
  return bicycleRecipe();
}

function snapshot(recipe: ComponentRecipe): ComponentSnapshot {
  return {
    schemaVersion: "component-snapshot/1",
    id: "cs",
    targetProfile: "web",
    components: [recipe],
    contentHash: "h",
  };
}

function doc(caseItem: DiagramGoldenCase, recipe: ComponentRecipe): SceneDocument {
  return {
    schemaVersion: "2.0",
    id: `doc-${caseItem.id}`,
    language: "zh",
    theme: { id: "classroom" },
    assets: [],
    scenes: [
      {
        id: "s1",
        layout: { template: "center" },
        nodes: [{ id: "n-b1", componentType: recipe.type, props: caseItem.spec }],
        beats: [{ id: "b1", narration: { text: `讲解${caseItem.kind}示意图（足够长的旁白用于时间轴）。` }, timeline: [] }],
      },
    ],
  };
}

function settings(recipe: ComponentRecipe) {
  return {
    themePreset: "classroom",
    measurerProfile: "naive-text/1",
    layoutEngine: { id: "stack", version: "1" },
    components: snapshot(recipe),
    limits: {},
  };
}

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

describe("示意图 golden corpus", () => {
  for (const caseItem of diagramGoldenCases) {
    it(`${caseItem.id}：可编译、确定性、内部部件可见（继承）`, () => {
      const recipe = recipeFor(caseItem.kind);
      const input = doc(caseItem, recipe);
      const a = compileDocument(input, settings(recipe));
      const b = compileDocument(input, settings(recipe));

      expect(a.ok).toBe(true);
      expect(a.artifactHash).toBe(b.artifactHash);

      const playable = JSON.parse(a.playable) as {
        scene: { root: KernelNode };
        timeline: Array<{ kind: string; nodeId: string }>;
      };
      const engine = new PlaybackEngine(a.playable);
      engine.seek(0);
      const eff = engine.state().effectiveOpacities;

      for (const symbol of caseItem.spec.symbols) {
        const id = `s1:n-b1#${symbol.id}`;
        expect(findNode(playable.scene.root, id), `${caseItem.id} 缺少 ${id}`).toBeDefined();
        expect(eff.get(id) ?? 0, `${caseItem.id} 部件不可见 ${id}`).toBeGreaterThan(0);
      }
      for (const connector of caseItem.spec.connectors ?? []) {
        const id = `s1:n-b1#${connector.id}`;
        expect(findNode(playable.scene.root, id), `${caseItem.id} 缺少 ${id}`).toBeDefined();
      }
    });
  }
});

describe("G4 能力一致门", () => {
  it("未实现能力记编译错误", () => {
    const bad: ComponentRecipe = {
      ...textRecipe("bad", { implements: ["visual.text"] }),
      rendererCapabilities: ["renderer.web", "gradient"],
    };
    const input: SceneDocument = {
      schemaVersion: "2.0",
      id: "doc-bad",
      language: "zh",
      theme: { id: "classroom" },
      assets: [],
      scenes: [
        {
          id: "s1",
          layout: { template: "center" },
          nodes: [{ id: "n-b1", componentType: "bad", props: { text: "x" } }],
          beats: [{ id: "b1", narration: { text: "x" }, timeline: [] }],
        },
      ],
    };
    const artifact = compileDocument(input, settings(bad));
    expect(artifact.ok).toBe(false);
    expect(artifact.issues.some((i) => i.code === "COMPILE_CAPABILITY")).toBe(true);
  });
});
