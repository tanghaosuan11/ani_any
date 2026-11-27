import type { CapabilitySnapshot, ComponentSnapshot, CompileSettings, FigurePlan, VisualCatalog } from "@aniany/contracts";
import { capabilitySnapshotFromCatalog } from "@aniany/contracts/visual-snapshot";
import { circuitDiagramRecipe, circuitSymbols } from "@aniany/components";
import { componentSnapshotOf } from "@aniany/components/snapshot";
import { extendVisualKit, textKit, visualCatalogOf } from "@aniany/components/kit";
import { FONT_METRICS_PROFILE } from "@aniany/core";
import type { DomainProfile } from "../module";
import { circuitDomainPack } from "../packs/circuit";

export const CIRCUIT_QUESTION = "画一个电池、电阻、灯泡串联的电路";

export const CIRCUIT_INSTRUCTIONS = [
  "只画电路部分：电池、电阻、灯泡、开关、导线等。",
  "忽略题目里的力学 / 受力 / 斜面 / 物块内容，不要输出 block、incline、forceArrow 等力学符号。",
].join("\n");

export const CIRCUIT_EXAMPLE_PLAN: FigurePlan = {
  schemaVersion: "figure-plan/1",
  domain: "circuit",
  archetype: "schematic",
  entities: [
    { id: "b1", role: "battery", symbol: "battery" },
    { id: "r1", role: "resistor", symbol: "resistor" },
    { id: "l1", role: "lamp", symbol: "lamp" },
  ],
  relations: [
    { id: "w1", from: { entity: "b1", port: "b" }, to: { entity: "r1", port: "a" }, kind: "wire" },
    { id: "w2", from: { entity: "r1", port: "b" }, to: { entity: "l1", port: "b" }, kind: "wire" },
    { id: "w3", from: { entity: "l1", port: "a" }, to: { entity: "b1", port: "a" }, kind: "wire" },
  ],
  layout: { mode: "rail", direction: "horizontal" },
};

const circuitKit = extendVisualKit(textKit, {
  components: [circuitDiagramRecipe()],
  catalog: [{ capability: "visual.diagram.circuit", slot: "beat.primary", source: "plan", summary: "电路示意图", artifactDomain: "circuit" }],
});

export function circuitComponents(): ComponentSnapshot {
  return componentSnapshotOf("cs-circuit", circuitKit);
}

export function circuitCatalog(): VisualCatalog {
  return visualCatalogOf(circuitKit);
}

export function circuitCapabilities(): CapabilitySnapshot {
  return capabilitySnapshotFromCatalog(circuitCatalog(), { id: "cap-circuit" });
}

export function circuitCompileSettings(): CompileSettings {
  return {
    themePreset: "classroom",
    measurerProfile: FONT_METRICS_PROFILE,
    layoutEngine: { id: "stack", version: "1" },
    components: circuitComponents(),
    // 画布跟随视口，示意图由布局放大（电路策略声明 contentFit=fill），相机不承担放大。
    limits: {},
    viewport: { width: 1920, height: 1080 },
  };
}

export function circuitPortResolver(symbol: string): string[] | undefined {
  const def = circuitSymbols[symbol];
  return def ? Object.keys(def.pins) : undefined;
}

const CIRCUIT_KEYWORDS = ["电路", "电池", "电阻", "灯泡", "电容", "电感", "串联", "并联", "开关", "电源", "导线"];

/** 单个「电池」「电阻」不足以说明要画电路；至少两个电路词或明确的画电路请求才认领。 */
function claimsCircuit(question: string): boolean {
  if (/电路图|画.{0,6}电路/.test(question)) return true;
  return CIRCUIT_KEYWORDS.filter((keyword) => question.includes(keyword)).length >= 2;
}

export const circuitProfile: DomainProfile = {
  id: "circuit",
  label: "电路",
  description: "电路示意图：明确涉及电池、电阻、灯泡、电容、电感、开关、电源、导线、串并联、电流/电压/电阻分析。",
  keywords: CIRCUIT_KEYWORDS,
  // 确定性优先：命中强电路信号才固定走电路，避免电池比较 / 万用表题被抢。
  claims(question) {
    return claimsCircuit(question);
  },
  components: circuitComponents(),
  capabilitySnapshot: circuitCapabilities(),
  visualCatalog: circuitCatalog(),
  compileSettings: circuitCompileSettings(),
  domainPack: circuitDomainPack,
  figure: {
    domain: "circuit",
    examples: [{ question: CIRCUIT_QUESTION, plan: CIRCUIT_EXAMPLE_PLAN }],
    portResolver: circuitPortResolver,
  },
  validate(representation) {
    const hasDiagram = representation.document.scenes.some((scene) =>
      scene.nodes.some((node) => node.componentType === "diagram")
    );
    return hasDiagram ? undefined : "生成失败：这次没有产出电路图（请重试，或换一个更明确的电路问题）";
  },
};
