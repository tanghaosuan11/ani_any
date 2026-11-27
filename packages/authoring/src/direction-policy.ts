import {
  type DirectionPolicy,
  type Intent,
  type InteractionRule,
  type RoleRule,
  type SceneRole,
  type VisualRule,
} from "@aniany/contracts";

/** 导演规划器的一部分：策略解析（默认值兜底）（入口与总体说明见 direction-planner.ts）。 */

/* ---- 解析后的策略（默认值兜底） ---- */

export interface ResolvedDirectionPolicy {
  id: string;
  version: string;
  arcs: Partial<Record<Intent, SceneRole[]>>;
  defaultArc: SceneRole[];
  roleRules: RoleRule[];
  visualCapabilities: string[];
  visualRules: VisualRule[];
  objectScenes: boolean;
  beatSplitRules: NonNullable<DirectionPolicy["beatSplitRules"]>;
  interactionRules: InteractionRule[];
  practice: { choice: "auto" | "off"; fill: "auto" | "off"; assignment: "match" | "drag" | "off"; text: "auto" | "off" };
  introduceKnowledge: boolean;
  hedgeUnverified: boolean;
  limits: { maxBeatsPerScene: number; maxScenes: number; maxKnowledgeConcepts: number };
}

const DEFAULT_ARC: SceneRole[] = ["introduce", "develop", "verify", "summarize"];

/** 内置各意图的参考弧线（narrative 评分参考，非硬模板）。 */
const DEFAULT_ARCS: Partial<Record<Intent, SceneRole[]>> = {
  solve: ["introduce", "develop", "verify"],
  explain: ["introduce", "develop", "summarize"],
  why: ["introduce", "develop", "summarize"],
  "how-to": ["introduce", "develop", "summarize"],
  compare: ["introduce", "compare", "summarize"],
  summarize: ["introduce", "develop", "summarize"],
  critique: ["introduce", "develop", "summarize"],
};

/** 默认角色规则（与既有 golden 对齐）：匹配「代入原式」而非裸「代入」，避免把「代入计算」误判为 verify。 */
const DEFAULT_ROLE_RULES: RoleRule[] = [
  { role: "verify", match: "验证|检验|代回|检查|代入原式|代入原方程" },
  { role: "summarize", match: "总结|回顾|小结|得出|结论|所以" },
  { role: "compare", match: "对比|比较|异同|区别" },
  { role: "introduce", match: "观察|识别|引入|认识|理解|什么是|列出|已知|问题|设" },
];

/** 默认交互规则：solve 意图的 verify 场景插入 check-understanding 选择交互。 */
const DEFAULT_INTERACTION_RULES: InteractionRule[] = [
  {
    role: "verify",
    intent: "solve",
    purpose: "check-understanding",
    learnerAction: "choose",
    requiredCapabilities: ["interaction.choice"],
  },
];

export function resolvePolicy(policy?: DirectionPolicy): ResolvedDirectionPolicy {
  return {
    id: policy?.id ?? "direction.default",
    version: policy?.version ?? "1",
    arcs: policy?.arcs ?? DEFAULT_ARCS,
    defaultArc: policy?.defaultArc ?? DEFAULT_ARC,
    roleRules: policy?.roleRules ?? DEFAULT_ROLE_RULES,
    visualCapabilities: policy?.visualCapabilities ?? [],
    visualRules: policy?.visualRules ?? [],
    objectScenes: policy?.objectScenes ?? false,
    beatSplitRules: policy?.beatSplitRules ?? [],
    interactionRules: policy?.interactionRules ?? DEFAULT_INTERACTION_RULES,
    practice: {
      choice: policy?.practice?.choice ?? "auto",
      fill: policy?.practice?.fill ?? "auto",
      assignment: policy?.practice?.assignment ?? "match",
      text: policy?.practice?.text ?? "off",
    },
    introduceKnowledge: policy?.introduceKnowledge ?? false,
    hedgeUnverified: policy?.hedgeUnverified ?? false,
    limits: {
      maxBeatsPerScene: policy?.limits?.maxBeatsPerScene ?? 8,
      maxScenes: policy?.limits?.maxScenes ?? 8,
      maxKnowledgeConcepts: policy?.limits?.maxKnowledgeConcepts ?? Number.POSITIVE_INFINITY,
    },
  };
}

/** 内置默认策略（无 DomainPack 时兜底）。 */
export const defaultDirectionPolicy: DirectionPolicy = {
  id: "direction.default",
  version: "1",
  arcs: DEFAULT_ARCS,
  defaultArc: DEFAULT_ARC,
  roleRules: DEFAULT_ROLE_RULES,
  interactionRules: DEFAULT_INTERACTION_RULES,
  practice: { choice: "auto", fill: "auto", assignment: "match", text: "off" },
};
