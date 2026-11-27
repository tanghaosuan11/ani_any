import { describe, expect, it } from "vitest";
import type { ComponentRecipe, ComponentSnapshot, DirectionPlan } from "@aniany/contracts";
import { factPartReveals, visiblePartSpotlights } from "../src/composition-parts";

/** 测试组件：实体部件 e-a、e-b、e-quiet，关系部件 r-ab 依赖 e-a 与 e-b。 */
const base = { version: "1", propsSchema: { parse: (input: unknown) => input }, measurementCapability: "measure.none", rendererCapabilities: ["renderer.web"], semanticCategory: "x", implements: [] };
const panel: ComponentRecipe = {
  ...base,
  type: "panel",
  parts: () => [{ name: "e-a" }, { name: "e-b" }, { name: "e-quiet" }, { name: "r-ab", dependsOn: ["e-a", "e-b"] }],
  expand: (_p, ctx) => ({ kind: "group", id: ctx.ref("root"), children: [] }),
};
const plain: ComponentRecipe = { ...base, type: "plain", expand: (_p, ctx) => ({ kind: "group", id: ctx.ref("root"), children: [] }) };
const components: ComponentSnapshot = { schemaVersion: "component-snapshot/1", id: "cs", targetProfile: "web", components: [panel, plain], contentHash: "cs" };

const beat = (id: string, semanticRefs: string[], emphasisRefs: string[] = []) => ({
  id,
  contentStepRef: "s",
  semanticRefs,
  visual: { requiredCapabilities: [], preferredCapabilities: [], emphasisRefs },
  narration: { text: "x", sentences: ["x"], claimRefs: [], semanticRefs: [] },
  interactionIntents: [],
});
const scene: DirectionPlan["scenes"][number] = { id: "s1", role: "develop", beats: [beat("b1", ["a"]), beat("b2", ["zzz"], ["b"]), beat("b3", ["a", "b"])] };

describe("事实部件按讲解出现（通用规则，不认组件类型）", () => {
  it("事实部件在首次涉及的拍出现", () => {
    const reveals = factPartReveals(scene, [{ id: "p", beatId: "b1", componentType: "panel", props: {} }], components, new Set());
    expect(Object.fromEntries([...reveals].map(([b, cs]) => [b, cs.map((c) => c.part)]))).toEqual({
      b1: ["p#e-a", "p#e-quiet"],
      b2: ["p#e-b"],
    });
  });

  it("同拍部件按组件声明顺序错开", () => {
    const reversed: DirectionPlan["scenes"][number] = { id: "s1", role: "develop", beats: [beat("b1", ["b", "a"])] };
    const reveals = factPartReveals(reversed, [{ id: "p", beatId: "b1", componentType: "panel", props: {} }], components, new Set());
    expect(reveals.get("b1")!.map((c) => c.part)).toEqual(["p#e-a", "p#e-b", "p#e-quiet"]);
  });

  it("宿主前不出现，跳过节点不发指令", () => {
    const late = factPartReveals(scene, [{ id: "p", beatId: "b2", componentType: "panel", props: {} }], components, new Set());
    expect(Object.fromEntries([...late].map(([b, cs]) => [b, cs.map((c) => c.part)]))).toEqual({ b2: ["p#e-b", "p#e-quiet"], b3: ["p#e-a"] });
    expect(factPartReveals(scene, [{ id: "q", beatId: "b1", componentType: "plain", props: {} }], components, new Set()).size).toBe(0);
    expect(factPartReveals(scene, [{ id: "p", beatId: "b1", componentType: "panel", props: {} }], components, new Set(["p"])).size).toBe(0);
  });
});

describe("聚光灯（通用规则，不认组件类型）", () => {
  it("聚光灯只给强调事实的部件", async () => {
    const { factPartSpotlights } = await import("../src/composition-parts");
    const spot = factPartSpotlights(scene, [{ id: "p", beatId: "b1", componentType: "panel", props: {} }, { id: "q", beatId: "b1", componentType: "plain", props: {} }], components, new Set());
    expect(Object.fromEntries(spot)).toEqual({ b2: ["p#e-b", "p#r-ab"] });
  });

  it("隐藏部件不留在聚光灯", () => {
    const changes = new Map([
      ["b1", [
        { part: "p#e-a", action: "hide" as const, sentence: 0, group: 0 },
        { part: "p#e-b", action: "show" as const, sentence: 0, group: 0 },
      ]],
      ["b2", [{ part: "p#e-a", action: "show" as const, sentence: 0, group: 0 }]],
    ]);
    const spot = new Map([
      ["b1", ["p#e-a", "p#e-b"]],
      ["b2", ["p#e-a", "p#e-b"]],
    ]);
    expect(Object.fromEntries(visiblePartSpotlights(scene, changes, spot))).toEqual({
      b1: ["p#e-b"],
      b2: ["p#e-a", "p#e-b"],
    });
  });
});
