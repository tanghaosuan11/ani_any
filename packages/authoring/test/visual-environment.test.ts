import { describe, expect, it } from "vitest";
import type { CapabilityDescriptor, CapabilitySnapshot, ComponentSnapshot, VisualCatalog, VisualGrammar } from "@aniany/contracts";
import { textRecipe } from "@aniany/contracts/testing";
import { DEFAULT_VISUAL_GRAMMARS, INTERACTION_FALLBACKS, resolveVisualEnvironment } from "../src/visual-environment";

function interaction(id: string): CapabilityDescriptor {
  return {
    id,
    kind: "interaction",
    version: "1",
    summary: id,
    supports: [],
    refs: [],
    constraints: {},
    platforms: ["web"],
  };
}

const catalog: VisualCatalog = {
  entries: [
    { capability: "visual.text", slot: "beat.primary" },
    { capability: "visual.equation.transform", slot: "beat.primary" },
    { capability: "visual.flow", slot: "scene.main" },
    { capability: "visual.reference", slot: "scene.reference" },
    { capability: "visual.compare", slot: "scene.main" },
    { capability: "visual.timeline", slot: "scene.main" },
    { capability: "visual.procedure-step", slot: "beat.primary" },
    { capability: "visual.scenario", slot: "step.overlay" },
  ],
};

const components: ComponentSnapshot = {
  schemaVersion: "component-snapshot/1",
  id: "cs-test",
  targetProfile: "web",
  components: catalog.entries.map((entry) => textRecipe(`c-${entry.capability}`, { implements: [entry.capability] })),
  contentHash: "hash",
};

const capability: CapabilitySnapshot = {
  schemaVersion: "capability-snapshot/1",
  id: "cap-test",
  targetProfile: "web",
  visual: [],
  interaction: [
    interaction("interaction.reveal"),
    interaction("interaction.choice"),
    interaction("interaction.drag"),
    interaction("interaction.fill"),
    interaction("interaction.text"),
  ],
  contentHash: "hash",
};

function environment(grammars?: VisualGrammar[]) {
  return resolveVisualEnvironment({ catalog, components, capability, ...(grammars ? { grammars } : {}) });
}

describe("VisualEnvironment 解析", () => {
  it("覆盖全部 catalog 能力与 slot", () => {
    const env = environment();
    expect(env.version).toBe("visual-environment/1");
    expect(env.targetProfile).toBe("web");
    expect(env.capabilities.map((capability) => capability.id)).toEqual(catalog.entries.map((entry) => entry.capability));
    expect(new Set(env.capabilities.map((capability) => capability.slot))).toEqual(
      new Set(["beat.primary", "scene.main", "scene.reference", "step.overlay"])
    );
  });

  it("按组件实现标记可用，不暴露组件名", () => {
    const env = environment();
    const flow = env.capabilities.find((capability) => capability.id === "visual.flow")!;
    expect(flow.available).toBe(true);
    expect(flow.slot).toBe("scene.main");
    expect(flow).not.toHaveProperty("componentType");
    const relation = env.capabilities.find((capability) => capability.id === "visual.diagram.relation");
    expect(relation).toBeUndefined();
  });

  it("grammar 按 requiredCapabilities 计算可用性", () => {
    const env = environment();
    const byId = new Map(env.grammars.map((grammar) => [grammar.id, grammar]));
    expect(byId.get("derivation")?.available).toBe(true);
    expect(byId.get("causal-chain")?.available).toBe(true);
    expect(byId.get("comparison")?.available).toBe(true);
    expect(byId.get("procedure")?.available).toBe(true);
    expect(byId.get("figure")?.available).toBe(false);
    expect(byId.get("relation-graph")?.available).toBe(false);
  });

  it("anyCapabilities 至少一个可用即可", () => {
    const figureCatalog: VisualCatalog = {
      entries: [...catalog.entries, { capability: "visual.geometry", slot: "beat.primary" }],
    };
    const figureComponents: ComponentSnapshot = {
      ...components,
      components: [
        ...components.components,
        textRecipe("geometry", { implements: ["visual.geometry"] }),
      ],
    };
    const env = resolveVisualEnvironment({ catalog: figureCatalog, components: figureComponents, capability });
    expect(env.grammars.find((grammar) => grammar.id === "figure")?.available).toBe(true);
  });

  it("交互按 fallback 顺序过滤可用能力", () => {
    const env = environment();
    const choose = env.interactions.find((item) => item.action === "choose")!;
    expect(choose.fallbacks).toEqual(INTERACTION_FALLBACKS.choose);
    expect(choose.capabilities).toEqual(["interaction.choice", "interaction.drag", "interaction.text"]);
    const input = env.interactions.find((item) => item.action === "input")!;
    expect(input.capabilities).toEqual(["interaction.fill", "interaction.text", "interaction.choice"]);
    const observe = env.interactions.find((item) => item.action === "observe")!;
    expect(observe.capabilities).toEqual([]);
  });

  it("自定义 grammar 目录只计算可用性", () => {
    const custom: VisualGrammar[] = [
      {
        id: "text",
        version: "2",
        slots: ["beat.primary"],
        requiredCapabilities: ["visual.text"],
        layouts: ["center"],
        capacity: {},
        fallbacks: [],
      },
    ];
    const env = environment(custom);
    expect(env.grammars).toEqual([{ ...custom[0], available: true }]);
    expect(DEFAULT_VISUAL_GRAMMARS.length).toBe(9);
  });
});
