import type { CapabilitySnapshot, CompileSettings, ComponentSnapshot, FigurePlan, VisualCatalog } from "@aniany/contracts";
import { capabilitySnapshotFromCatalog } from "@aniany/contracts/visual-snapshot";
import { mechanicsRecipe, mechanicsSymbols } from "@aniany/components";
import { componentSnapshotOf } from "@aniany/components/snapshot";
import { extendVisualKit, textKit, visualCatalogOf } from "@aniany/components/kit";
import { FONT_METRICS_PROFILE } from "@aniany/core";
import type { DomainProfile } from "../module";
import { mechanicsDomainPack } from "../packs/mechanics";

export const MECHANICS_QUESTION = "画出静止在水平地面上的物块的受力示意图";

export const MECHANICS_INSTRUCTIONS = [
  "你在规划一张受力示意图（free-body diagram），不是电路，也不是流程图。",
  "entities：",
  "- 恰好一个受力物体：symbol = block（方块，可选 wheel），role = object。",
  "- 可选接触面：symbol = ground（水平地面）或 incline（斜面）；斜面用 data.rotate 给倾角（度，0 = 水平）。",
  "- 每个力：symbol = forceArrow；role 取 gravity / normal / friction / tension / applied / other；label 写符号（G / N / f / T / F）；",
  "  data.magnitude 是相对长度（0.5～1.5）。",
  "- 重力、支持力的方向由代码确定，不要给 data.rotate；摩擦力、外力、拉力用 data.rotate 给方向（屏幕坐标：0 向右、90 向下）。",
  "- 不要输出坐标、像素或画法；不要把力画成 relation。",
  "- 只画受力物体与力；忽略题目里的电路 / 电池 / 电阻 / 灯泡内容，不要输出电路符号。",
].join("\n");

export const MECHANICS_EXAMPLE_PLAN: FigurePlan = {
  schemaVersion: "figure-plan/1",
  domain: "mechanics",
  archetype: "schematic",
  entities: [
    { id: "body", role: "object", symbol: "block" },
    { id: "ground", role: "support", symbol: "ground" },
    { id: "gravity", role: "gravity", symbol: "forceArrow", label: "G", data: { magnitude: 1 } },
    { id: "normal", role: "normal", symbol: "forceArrow", label: "N", data: { magnitude: 0.9 } },
    { id: "friction", role: "friction", symbol: "forceArrow", label: "f", data: { magnitude: 0.6, rotate: 180 } },
  ],
  relations: [],
};

const mechanicsKit = extendVisualKit(textKit, {
  components: [mechanicsRecipe()],
  catalog: [{ capability: "visual.diagram.mechanics", slot: "beat.primary", source: "plan", summary: "受力示意图", artifactDomain: "mechanics" }],
});

export function mechanicsComponents(): ComponentSnapshot {
  return componentSnapshotOf("cs-mechanics", mechanicsKit);
}

export function mechanicsCatalog(): VisualCatalog {
  return visualCatalogOf(mechanicsKit);
}

export function mechanicsCapabilities(): CapabilitySnapshot {
  return capabilitySnapshotFromCatalog(mechanicsCatalog(), { id: "cap-mechanics" });
}

export function mechanicsCompileSettings(): CompileSettings {
  return {
    themePreset: "classroom",
    measurerProfile: FONT_METRICS_PROFILE,
    layoutEngine: { id: "stack", version: "1" },
    components: mechanicsComponents(),
    limits: {},
    viewport: { width: 1920, height: 1080 },
  };
}

export function mechanicsPortResolver(symbol: string): string[] | undefined {
  const def = mechanicsSymbols[symbol];
  return def ? Object.keys(def.pins) : undefined;
}

/**
 * 只认「明确要受力图 / 受力分析」的题，避免把一般物理题都路由到力学。
 * 其它物理题仍走通用（公式/要点/推导），需要时再扩展力学能力。
 */
const MECHANICS_KEYWORDS = [
  "受力分析",
  "受力示意图",
  "受力图",
  "受力情况",
  "画出受力",
  "力的示意图",
  "受到几个力",
];

export const mechanicsProfile: DomainProfile = {
  id: "mechanics",
  label: "力学",
  description: "力学受力示意图：对物体进行受力分析、画出受力示意图（重力 / 支持力 / 摩擦力 / 外力）。",
  keywords: MECHANICS_KEYWORDS,
  claims(question) {
    return MECHANICS_KEYWORDS.some((keyword) => question.includes(keyword));
  },
  components: mechanicsComponents(),
  capabilitySnapshot: mechanicsCapabilities(),
  visualCatalog: mechanicsCatalog(),
  compileSettings: mechanicsCompileSettings(),
  domainPack: mechanicsDomainPack,
  figure: {
    domain: "mechanics",
    examples: [{ question: MECHANICS_QUESTION, plan: MECHANICS_EXAMPLE_PLAN }],
    portResolver: mechanicsPortResolver,
    instructions: MECHANICS_INSTRUCTIONS,
  },
  validate(representation) {
    const hasDiagram = representation.document.scenes.some((scene) =>
      scene.nodes.some((node) => node.componentType === "diagram")
    );
    return hasDiagram ? undefined : "生成失败：这次没有产出受力示意图（请重试，或把要分析的物体和力说得更明确）";
  },
};
