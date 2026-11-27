import type { InteractionIntent } from "./direction";
import type { LayoutTemplate } from "./domain-pack";
import type { VisualSlot } from "./visual-catalog";

/**
 * Scene Staging 的视觉环境：由 VisualCatalog / ComponentSnapshot / CapabilitySnapshot 解析出的抽象视图。
 *
 * Staging 只使用 grammar、slot、能力和 fallback；具体组件由 Binding 层解析。
 */

export type VisualGrammarId =
  | "derivation"
  | "causal-chain"
  | "relation-graph"
  | "comparison"
  | "timeline"
  | "procedure"
  | "scenario"
  | "figure"
  | "text";

export interface VisualGrammar {
  id: VisualGrammarId;
  version: string;
  slots: VisualSlot[];
  /** 全部可用时 grammar 才可用；空数组表示不限制。 */
  requiredCapabilities: string[];
  /** 至少一个可用时 grammar 才可用；用于「电路 / 力学 / 几何任一」这类语法。 */
  anyCapabilities?: string[];
  layouts: LayoutTemplate[];
  capacity: {
    maxNodes?: number;
    maxChars?: number;
    maxColumns?: number;
  };
  /** grammar 级降级链；不是组件级替换。 */
  fallbacks: VisualGrammarId[];
  /** 解析时填充：requiredCapabilities 是否全部可用。 */
  available?: boolean;
}

export interface ResolvedVisualCapability {
  id: string;
  slot: VisualSlot;
  source: "component" | "plan" | "engine";
  available: boolean;
  fallbacks: string[];
}

export interface ResolvedInteraction {
  action: InteractionIntent["learnerAction"];
  /** 当前 target 可用的能力，按 fallback 顺序排列。 */
  capabilities: string[];
  /** 完整 fallback 顺序；capabilities 是它的可用子集。 */
  fallbacks: string[];
}

export interface VisualEnvironment {
  version: "visual-environment/1";
  targetProfile: string;
  grammars: VisualGrammar[];
  capabilities: ResolvedVisualCapability[];
  interactions: ResolvedInteraction[];
}
