import type {
  BeatSplitRule,
  DirectionPolicy,
  InteractionRule,
  LayoutPolicy,
  PracticePolicy,
  RoleRule,
  VisualRule,
} from "./domain-pack";
import type { InteractionIntent } from "./direction";

/** 教学脚本策略：决定讲什么、顺序、拆拍和教学任务。 */
export interface LessonScriptPolicy {
  readonly id: string;
  readonly version: string;
  roleRules?: RoleRule[];
  beatSplitRules?: BeatSplitRule[];
  /** 教学交互规则；能力选择已剥离，由 Staging 决定实现。 */
  interactionRules?: Array<Omit<InteractionRule, "requiredCapabilities">>;
  practice?: PracticePolicy;
  introduceKnowledge?: boolean;
  hedgeUnverified?: boolean;
  limits?: { maxKnowledgeConcepts?: number };
}

/** Staging 策略：决定视觉语法、布局、交互实现和容量。 */
export interface StagingPolicy {
  readonly id: string;
  readonly version: string;
  visualCapabilities?: string[];
  objectScenes?: boolean;
  visualRules?: VisualRule[];
  layout?: LayoutPolicy;
  grammars?: {
    preferred?: string[];
    forbidden?: string[];
  };
  interactionFallbacks?: Partial<Record<InteractionIntent["learnerAction"], string[]>>;
  limits?: {
    maxScenes?: number;
    maxNodesPerScene?: number;
  };
}

/** 从既有 DirectionPolicy 拆出教学脚本策略；不复制视觉字段。 */
export function lessonScriptPolicyFromDirection(policy?: DirectionPolicy): LessonScriptPolicy {
  return {
    id: policy ? `${policy.id}.lesson-script` : "lesson-script.default",
    version: policy?.version ?? "1",
    ...(policy?.roleRules ? { roleRules: policy.roleRules } : {}),
    ...(policy?.beatSplitRules ? { beatSplitRules: policy.beatSplitRules } : {}),
    ...(policy?.interactionRules
      ? {
          interactionRules: policy.interactionRules.map(({ requiredCapabilities: _capabilities, ...rule }) => rule),
        }
      : {}),
    ...(policy?.practice ? { practice: policy.practice } : {}),
    ...(policy?.introduceKnowledge !== undefined ? { introduceKnowledge: policy.introduceKnowledge } : {}),
    ...(policy?.hedgeUnverified !== undefined ? { hedgeUnverified: policy.hedgeUnverified } : {}),
    ...(policy?.limits?.maxKnowledgeConcepts !== undefined
      ? { limits: { maxKnowledgeConcepts: policy.limits.maxKnowledgeConcepts } }
      : {}),
  };
}

/** 从既有 DirectionPolicy 拆出 Staging 策略；不复制教学字段。 */
export function stagingPolicyFromDirection(policy?: DirectionPolicy, layout?: LayoutPolicy): StagingPolicy {
  return {
    id: policy ? `${policy.id}.staging` : "staging.default",
    version: policy?.version ?? "1",
    ...(policy?.visualCapabilities ? { visualCapabilities: policy.visualCapabilities } : {}),
    ...(policy?.objectScenes !== undefined ? { objectScenes: policy.objectScenes } : {}),
    ...(policy?.visualRules ? { visualRules: policy.visualRules } : {}),
    ...(layout ? { layout } : {}),
    ...(policy?.limits?.maxScenes !== undefined
      ? { limits: { maxScenes: policy.limits.maxScenes } }
      : {}),
  };
}
