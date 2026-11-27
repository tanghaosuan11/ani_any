import type {
  BeatPlan,
  CapabilitySnapshot,
  CompileSettings,
  ComponentSnapshot,
  ComposePropsContext,
  DomainPack,
  FigurePlan,
  FigurePlanTask,
  VisualCatalog,
  VisualRule,
} from "@aniany/contracts";
import { capabilitySnapshotFromCatalog } from "@aniany/contracts/visual-snapshot";
import { circuitDiagramRecipe, mechanicsRecipe } from "@aniany/components";
import { componentSnapshotOf } from "@aniany/components/snapshot";
import { extendVisualKit, generalKit, visualCatalogOf } from "@aniany/components/kit";
import { circuitComposeProps } from "../packs/circuit";
import { mechanicsComposeProps } from "../packs/mechanics";
import { generalDomainPack } from "../packs/general";
import type { DomainProfile } from "../module";
import { FONT_METRICS_PROFILE } from "@aniany/core";
import { CIRCUIT_EXAMPLE_PLAN, CIRCUIT_INSTRUCTIONS, CIRCUIT_QUESTION, circuitPortResolver } from "./circuit";
import { MECHANICS_EXAMPLE_PLAN, MECHANICS_INSTRUCTIONS, MECHANICS_QUESTION, mechanicsPortResolver } from "./mechanics";

/** 物理综合：一张课里同时可能出现电路图与受力图。 */

const physicsKit = extendVisualKit(generalKit, {
  components: [circuitDiagramRecipe({ type: "circuit-diagram" }), mechanicsRecipe({ type: "mechanics-diagram" })],
  catalog: [
    { capability: "visual.diagram.circuit", slot: "beat.primary", source: "plan", summary: "电路示意图", artifactDomain: "circuit" },
    { capability: "visual.diagram.mechanics", slot: "beat.primary", source: "plan", summary: "受力示意图", artifactDomain: "mechanics" },
  ],
});

export function physicsComponents(): ComponentSnapshot {
  return componentSnapshotOf("cs-physics", physicsKit);
}

export function physicsCatalog(): VisualCatalog {
  return visualCatalogOf(physicsKit);
}

export function physicsCapabilities(): CapabilitySnapshot {
  return capabilitySnapshotFromCatalog(physicsCatalog(), {
    id: "cap-physics",
    interaction: [
      { id: "interaction.reveal", kind: "interaction", version: "1", summary: "点按展开回看", supports: [], refs: [], constraints: {}, platforms: ["web"] },
      { id: "interaction.choice", kind: "interaction", version: "1", summary: "选择题作答", supports: [], refs: [], constraints: {}, platforms: ["web"] },
      { id: "interaction.slider", kind: "interaction", version: "1", summary: "拖动参数", supports: [], refs: [], constraints: {}, platforms: ["web"] },
      { id: "interaction.fill", kind: "interaction", version: "1", summary: "填空作答", supports: [], refs: [], constraints: {}, platforms: ["web"] },
      { id: "interaction.match", kind: "interaction", version: "1", summary: "概念配对", supports: [], refs: [], constraints: {}, platforms: ["web"] },
      { id: "interaction.drag", kind: "interaction", version: "1", summary: "概念拖拽", supports: [], refs: [], constraints: {}, platforms: ["web"] },
      { id: "interaction.text", kind: "interaction", version: "1", summary: "自由文字", supports: [], refs: [], constraints: {}, platforms: ["web"] },
    ],
  });
}

export function physicsCompileSettings(): CompileSettings {
  return {
    themePreset: "classroom",
    measurerProfile: FONT_METRICS_PROFILE,
    layoutEngine: { id: "stack", version: "1" },
    components: physicsComponents(),
    limits: {},
    viewport: { width: 1920, height: 1080 },
  };
}

export const PHYSICS_FIGURE_TASKS: FigurePlanTask[] = [
  {
    domain: "circuit",
    capability: "visual.diagram.circuit",
    examples: [{ question: CIRCUIT_QUESTION, plan: CIRCUIT_EXAMPLE_PLAN }],
    portResolver: circuitPortResolver,
    instructions: CIRCUIT_INSTRUCTIONS,
  },
  {
    domain: "mechanics",
    capability: "visual.diagram.mechanics",
    examples: [{ question: MECHANICS_QUESTION, plan: MECHANICS_EXAMPLE_PLAN }],
    portResolver: mechanicsPortResolver,
    instructions: MECHANICS_INSTRUCTIONS,
  },
];

export function physicsComposeProps(
  _beat: BeatPlan,
  componentType: string,
  figurePlan?: FigurePlan,
  _context?: ComposePropsContext
): Record<string, unknown> | undefined {
  if (componentType === "circuit-diagram") return circuitComposeProps(figurePlan);
  if (componentType === "mechanics-diagram") return mechanicsComposeProps(figurePlan);
  return undefined;
}

export function physicsVisualRules(): VisualRule[] {
  return [
    { when: { match: "电路|电池|电阻|灯泡|电容|电感|串联|并联" }, capabilities: ["visual.diagram.circuit"] },
    { when: { match: "受力|力学|斜面|物块|支持力|摩擦力|重力|合力" }, capabilities: ["visual.diagram.mechanics"] },
  ];
}

/**
 * 物理综合：只有同时出现电路与力学信号时才认领，避免抢单科题。
 * direction 用 visualRules 按步骤选图；figure-plan 同时跑电路与力学两个领域。
 */

const CIRCUIT_SIGNAL = /电路|电池|电阻|灯泡|电容|电感|串联|并联/;
const MECHANICS_SIGNAL = /受力|力学|斜面|物块|支持力|摩擦力|合力/;

const physicsDomainPack: DomainPack = {
  ...generalDomainPack,
  id: "physics",
  direction: {
    ...generalDomainPack.direction,
    id: "physics.direction",
    visualRules: physicsVisualRules(),
  },
  composition: {
    ...generalDomainPack.composition,
    id: "physics.composition",
    layout: { id: "physics.layout", version: "1", default: { template: "flow", widthBudget: "viewport", arrange: "column" } },
    composeProps: physicsComposeProps,
  },
};

export const physicsProfile: DomainProfile = {
  id: "physics",
  label: "物理综合",
  description: "物理综合：同一道题里既有电路图又有受力分析（如斜面上的物块与相连电路）。",
  keywords: [],
  claims(question) {
    return CIRCUIT_SIGNAL.test(question) && MECHANICS_SIGNAL.test(question);
  },
  components: physicsComponents(),
  capabilitySnapshot: physicsCapabilities(),
  visualCatalog: physicsCatalog(),
  compileSettings: physicsCompileSettings(),
  domainPack: physicsDomainPack,
  figure: {
    domain: "multi",
    tasks: PHYSICS_FIGURE_TASKS,
  },
  derivation: true,
  validate(representation) {
    const hasDiagram = representation.document.scenes.some((scene) =>
      scene.nodes.some((node) => node.componentType === "circuit-diagram" || node.componentType === "mechanics-diagram")
    );
    return hasDiagram ? undefined : "生成失败：这次没有产出示意图（请重试，或把电路与受力对象说清楚）";
  },
};
