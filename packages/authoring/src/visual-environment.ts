import type {
  CapabilitySnapshot,
  ComponentSnapshot,
  InteractionIntent,
  VisualCatalog,
  VisualEnvironment,
  VisualGrammar,
} from "@aniany/contracts";

/**
 * 把 VisualCatalog / ComponentSnapshot / CapabilitySnapshot 解析成 Staging 可消费的抽象视图。
 *
 * 只暴露能力、slot、grammar 和 fallback；不暴露组件名。具体组件由 Binding 层解析。
 */

export interface VisualEnvironmentInput {
  catalog: VisualCatalog;
  components: ComponentSnapshot;
  /** 交互能力快照；缺省时没有可用交互。 */
  capability?: CapabilitySnapshot;
  targetProfile?: string;
  grammars?: VisualGrammar[];
}

type LearnerAction = InteractionIntent["learnerAction"];

/** 默认交互降级链；实际可用项按 capability 过滤。 */
export const INTERACTION_FALLBACKS: Record<LearnerAction, string[]> = {
  tap: ["interaction.reveal"],
  choose: ["interaction.choice", "interaction.match", "interaction.drag", "interaction.text"],
  drag: ["interaction.drag", "interaction.match", "interaction.choice"],
  input: ["interaction.fill", "interaction.text", "interaction.choice"],
  observe: ["interaction.slider"],
};

/** v0 视觉语法目录；只描述表达方式与能力需求，不绑定组件。 */
export const DEFAULT_VISUAL_GRAMMARS: VisualGrammar[] = [
  {
    id: "derivation",
    version: "1",
    slots: ["beat.primary"],
    requiredCapabilities: ["visual.equation.transform"],
    layouts: ["derivation", "board", "lecture"],
    capacity: { maxNodes: 20 },
    fallbacks: ["text"],
  },
  {
    id: "causal-chain",
    version: "1",
    slots: ["scene.main", "scene.aside"],
    requiredCapabilities: ["visual.flow"],
    layouts: ["board", "derivation", "flow"],
    capacity: { maxNodes: 8 },
    fallbacks: ["relation-graph", "text"],
  },
  {
    id: "relation-graph",
    version: "1",
    slots: ["scene.reference", "scene.board", "beat.primary"],
    requiredCapabilities: ["visual.diagram.relation"],
    layouts: ["board"],
    capacity: { maxNodes: 12 },
    fallbacks: ["text"],
  },
  {
    id: "comparison",
    version: "1",
    slots: ["scene.main"],
    requiredCapabilities: ["visual.compare"],
    layouts: ["compare", "grid", "table", "center", "lecture"],
    capacity: { maxColumns: 4 },
    fallbacks: ["text"],
  },
  {
    id: "timeline",
    version: "1",
    slots: ["scene.main"],
    requiredCapabilities: ["visual.timeline"],
    layouts: ["timeline", "center"],
    capacity: { maxNodes: 12 },
    fallbacks: ["text"],
  },
  {
    id: "procedure",
    version: "1",
    slots: ["scene.main", "beat.primary"],
    requiredCapabilities: ["visual.procedure-step"],
    layouts: ["board", "flow"],
    capacity: { maxNodes: 10 },
    fallbacks: ["text"],
  },
  {
    id: "scenario",
    version: "1",
    slots: ["step.overlay"],
    requiredCapabilities: ["visual.scenario"],
    layouts: ["board", "center", "flow"],
    capacity: { maxNodes: 12 },
    fallbacks: ["text"],
  },
  {
    id: "figure",
    version: "1",
    slots: ["beat.primary"],
    requiredCapabilities: [],
    anyCapabilities: ["visual.diagram.circuit", "visual.diagram.mechanics", "visual.geometry", "visual.plot"],
    layouts: ["center", "board", "derivation"],
    capacity: { maxNodes: 24 },
    fallbacks: ["text"],
  },
  {
    id: "text",
    version: "1",
    slots: ["beat.primary"],
    requiredCapabilities: ["visual.text"],
    // 文字是最终回退：布局策略选出的模板都应能落文字（分页交给 Compile）。
    layouts: ["center", "lecture", "flow", "grid", "derivation", "board", "compare", "table", "timeline"],
    capacity: { maxChars: 1200 },
    fallbacks: [],
  },
];

export function resolveVisualEnvironment(input: VisualEnvironmentInput): VisualEnvironment {
  const capabilities = input.catalog.entries.map((entry) => ({
    id: entry.capability,
    slot: entry.slot,
    source: entry.source ?? ("component" as const),
    available: input.components.components.some((component) => component.implements.includes(entry.capability)),
    fallbacks: entry.fallbacks ?? [],
  }));
  const capabilityById = new Map(capabilities.map((capability) => [capability.id, capability]));

  const availableInteractions = new Set((input.capability?.interaction ?? []).map((descriptor) => descriptor.id));
  const interactions = (Object.keys(INTERACTION_FALLBACKS) as LearnerAction[]).map((action) => {
    const fallbacks = INTERACTION_FALLBACKS[action];
    return {
      action,
      capabilities: fallbacks.filter((id) => availableInteractions.has(id)),
      fallbacks,
    };
  });

  const grammars = (input.grammars ?? DEFAULT_VISUAL_GRAMMARS).map((grammar) => {
    const all = grammar.requiredCapabilities.every((id) => capabilityById.get(id)?.available === true);
    const any = !grammar.anyCapabilities || grammar.anyCapabilities.length === 0
      ? true
      : grammar.anyCapabilities.some((id) => capabilityById.get(id)?.available === true);
    return { ...grammar, available: all && any };
  });

  return {
    version: "visual-environment/1",
    targetProfile: input.targetProfile ?? input.components.targetProfile ?? "web",
    grammars,
    capabilities,
    interactions,
  };
}
