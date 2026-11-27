import { z } from "zod";
import { definePrompt, type ChatModel } from "@aniany/models";

/**
 * 题型/领域路由（LLM 判断）。
 *
 * 领域由模型在注册的选项里选择最合适的一个。
 * authoring 不认识具体领域（不写死 circuit 关键词）；领域描述由装配层注入。
 */

export interface QuestionDomainOption {
  id: string;
  description: string;
}

const DomainChoiceSchema = z.object({ domain: z.string() });

const ROUTE_PROMPT = definePrompt(
  "route.question-domain",
  [
    "你是教学动画引擎的题型路由器。",
    "根据题目内容，从下面注册的领域中选择最合适的一个 id。",
    "只输出 JSON：{\"domain\":\"<id>\"}。不要解释，不要输出其它字段。",
    "优先选择能真正帮助讲解的视觉领域；不确定时选通用文字领域。",
  ].join("\n"),
  "可选领域：\n{domains}\n\n题目：\n{question}"
);

export interface RouteDecision {
  domain: string;
  /** 决策来源：确定性求解器/关键词优先，或 LLM，或兜底。 */
  source: "solver" | "keyword" | "model" | "fallback";
}

/** LLM 选择领域；失败/越界时使用调用方给的 fallback，并把来源显式返回（可观测）。 */
export async function routeQuestionDomain(
  chat: ChatModel,
  question: string,
  domains: QuestionDomainOption[],
  fallback?: string
): Promise<RouteDecision> {
  const allowed = new Set(domains.map((domain) => domain.id));
  const list = domains.map((domain) => `- ${domain.id}: ${domain.description}`).join("\n");
  const { system, user } = ROUTE_PROMPT.render({ domains: list, question });
  try {
    // 温度 0：同一道题每次路由到同一个领域（领域决定课程结构，随机分流会让同一道题时而 1 幕、时而 5 幕）。
    const result = await chat.generate({ system, user, schema: DomainChoiceSchema, temperature: 0 });
    const parsed = DomainChoiceSchema.safeParse(result.parsed);
    if (parsed.success && allowed.has(parsed.data.domain)) {
      return { domain: parsed.data.domain, source: "model" };
    }
  } catch {
    // fall through to deterministic fallback
  }
  return {
    domain: fallback && allowed.has(fallback) ? fallback : (domains[0]?.id ?? "general"),
    source: "fallback",
  };
}

export async function classifyQuestionDomain(
  chat: ChatModel,
  question: string,
  domains: QuestionDomainOption[],
  fallback?: string
): Promise<string> {
  return (await routeQuestionDomain(chat, question, domains, fallback)).domain;
}
