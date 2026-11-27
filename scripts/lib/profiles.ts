import { routeQuestionDomain, type RouteDecision } from "@aniany/authoring";
import { DOMAIN_PROFILES, circuitProfile, generalProfile } from "@aniany/domains/profiles";
import type { DomainProfile } from "@aniany/domains";
import type { DirectionPolicy } from "@aniany/contracts";
import type { ChatModel } from "@aniany/models";
import { createAuthoringWorkflow } from "@aniany/workflow";
import type { RuntimeModels } from "./llm";
import type { WorkflowExtras } from "./profile-types";

/**
 * 领域 Profile 注册表（装配层）。
 *
 * 每个领域一个文件；这里只做注册、路由、workflow 装配。
 * LLM 只返回 profile id。
 */

const PROFILES = DOMAIN_PROFILES;
// 历史运行里的「algebra」已并入通用（求解器是通用能力），按通用重放。
const PROFILE_BY_ID = new Map<string, DomainProfile>([...PROFILES.map((profile) => [profile.id, profile] as const), ["algebra", generalProfile]]);

export function profileFor(id: string): DomainProfile {
  return PROFILE_BY_ID.get(id) ?? generalProfile;
}

export function domainOptions(): Array<{ id: string; description: string }> {
  return PROFILES.map(({ id, description }) => ({ id, description }));
}

/** 模型失败时的确定性兜底：按注册顺序匹配关键词；都不中 → general。 */
export function fallbackDomain(question: string): string {
  for (const profile of PROFILES) {
    if (profile.keywords.some((keyword) => question.includes(keyword))) return profile.id;
  }
  return "general";
}

export interface ResolvedProfile {
  profile: DomainProfile;
  decision: RouteDecision;
}

/** 只用确定性规则选领域：求解器 / 关键词认领，否则关键词兜底（不调用模型）。演示案例与路由共用。 */
export function deterministicProfile(question: string): DomainProfile {
  return PROFILES.find((profile) => profile.claims?.(question)) ?? profileFor(fallbackDomain(question));
}

/** 先让确定性 claim（求解器/关键词）选领域，再让 LLM 处理模糊题；未知 id 回退 general。 */
export async function resolveProfileWithDecision(
  models: Pick<RuntimeModels, "chat">,
  question: string
): Promise<ResolvedProfile> {
  // 确定性优先：清晰可解的题（如一元一次方程）固定走对应领域，
  // 避免被 LLM 路由到 general 变成纯文字。
  const claimed = PROFILES.find((profile) => profile.claims?.(question));
  if (claimed) {
    return {
      profile: claimed,
      decision: { domain: claimed.id, source: (claimed.solvers?.length ?? 0) > 0 ? "solver" : "keyword" },
    };
  }

  const fallback = fallbackDomain(question);
  const decision = await routeQuestionDomain(models.chat, question, domainOptions(), fallback);
  // 电路图是硬校验：模型选中 circuit 但没有明确电路信号时退回通用，避免电池比较 / 工具使用被画成电路。
  if (decision.domain === "circuit" && circuitProfile.claims && !circuitProfile.claims(question)) {
    return { profile: generalProfile, decision: { domain: "general", source: "fallback" } };
  }
  return { profile: profileFor(decision.domain), decision };
}

export async function resolveProfile(
  models: Pick<RuntimeModels, "chat">,
  question: string
): Promise<DomainProfile> {
  return (await resolveProfileWithDecision(models, question)).profile;
}

/** 新 lesson 默认细讲的知识点数量；入口与播放器生成共用。 */
export const LESSON_KNOWLEDGE_CONCEPTS = 3;

/** 导演策略装配：领域包默认值 + 调用方 extras + 求解器拆拍规则。 */
export function directionPolicyFor(profile: DomainProfile, extras: WorkflowExtras = {}): DirectionPolicy {
  const solvers = profile.solvers ?? [];
  // 求解器附带的拆拍规则（只作用于公式变形步骤）并入导演策略：规则跟着能力走，领域包之间互不依赖。
  const solverRules = solvers.flatMap((pack) => (pack.direction.beatSplitRules ?? []).filter((rule) => rule.transformOnly));
  const policy = {
    ...profile.domainPack.direction,
    ...(extras.practice ? { practice: extras.practice } : {}),
    ...(extras.objects !== undefined ? { objectScenes: extras.objects } : {}),
    ...(extras.knowledgeConcepts !== undefined
      ? { limits: { ...profile.domainPack.direction.limits, maxKnowledgeConcepts: extras.knowledgeConcepts } }
      : {}),
    ...(extras.hedgeUnverified !== undefined ? { hedgeUnverified: extras.hedgeUnverified } : {}),
  };
  return solverRules.length > 0
    ? { ...policy, beatSplitRules: [...(policy.beatSplitRules ?? []), ...solverRules] }
    : policy;
}

/** 唯一 workflow 装配入口：profile + 模型 → workflow。 */
export function buildWorkflow(
  profile: DomainProfile,
  models: Pick<RuntimeModels, "chat" | "choiceChat" | "figureModel" | "scenarioChat">,
  extras: WorkflowExtras = {}
) {
  const figure = profile.figure;
  const solvers = profile.solvers ?? [];
  const direction = directionPolicyFor(profile, extras);
  return createAuthoringWorkflow({
    chat: models.chat,
    ...(models.choiceChat ? { choiceChat: models.choiceChat } : {}),
    ...(extras.vision ? { vision: extras.vision } : {}),
    ...(extras.assetSource ? { assetSource: extras.assetSource } : {}),
    ...(figure && models.figureModel ? { figureModel: models.figureModel } : {}),
    // 情景面板默认开思考（关思考画面明显变差）；装配层可经 scenarioChat 换成实验配置。
    ...(profile.scenario ? { scenarioModel: models.scenarioChat ?? models.chat } : {}),
    ...(extras.scenarioSkipComputed !== undefined ? { scenarioSkipComputed: extras.scenarioSkipComputed } : {}),
    ...(extras.explanationUnits ? { explanationUnits: true } : {}),
    ...(extras.stagingMode ? { stagingMode: extras.stagingMode } : {}),
    ...(profile.derivation ? { derivationModel: models.chat } : {}),
    // 流程图与情景面板一样是画面设计，同用开思考的模型。
    ...(profile.flow ? { flowModel: models.scenarioChat ?? models.chat } : {}),
    components: profile.components,
    capabilitySnapshot: profile.capabilitySnapshot,
    visualCatalog: profile.visualCatalog,
    compileSettings: profile.compileSettings,
    domainPack: { ...profile.domainPack, direction },
    ...(solvers.length > 0 ? { solvers } : {}),
    ...(extras.hedgeUnverified !== undefined ? { hedgeUnverified: extras.hedgeUnverified } : {}),
    ...(figure
      ? {
          figureDomain: figure.domain,
          ...(figure.examples ? { figureExamples: figure.examples } : {}),
          ...(figure.portResolver ? { figurePortResolver: figure.portResolver } : {}),
          ...(figure.instructions ? { figureInstructions: figure.instructions } : {}),
          ...(figure.tasks ? { figureTasks: figure.tasks } : {}),
        }
      : {}),
  }).workflow;
}

export { PROFILES };
export type { DomainProfile, WorkflowExtras };
export type { ChatModel };
