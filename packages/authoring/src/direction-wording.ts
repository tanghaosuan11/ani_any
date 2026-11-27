import {
  type ContentModel,
  type Step,
} from "@aniany/contracts";
import { messagesFor, type DirectionMessages } from "./direction-messages";

/** 导演规划器的一部分：措辞：步骤事实 → 标题 / 旁白（入口与总体说明见 direction-planner.ts）。 */

/* ---- 措辞：步骤事实 → 标题 / 旁白（按讲解语言取表） ---- */

/** 对未核实主张加限定措辞；只在新内容模型带 claim verification 时生效。 */
export function hedgeUnverified(text: string, claimRefs: readonly string[], contentModel: ContentModel): string {
  const byId = new Map(contentModel.claims.map((claim) => [claim.id, claim]));
  const flags = new Set(claimRefs.map((ref) => byId.get(ref)?.verification).filter((value): value is NonNullable<typeof value> => value !== undefined));
  if (flags.has("conflicting")) return /^存在争议/.test(text) ? text : `存在争议：${text}`;
  if (flags.has("assumption")) return /^按假设/.test(text) ? text : `按假设：${text}`;
  if (flags.has("unverified")) return /^一般认为/.test(text) ? text : `一般认为，${text}`;
  return text;
}

/**
 * 步骤标题：领域求解器给的事实性步骤名优先；其余按 kind 由措辞表给出。
 * reason 步骤的序号（「分析 n」）由调用方按讲解顺序计数。
 */
export function headingOf(step: Step, ordinal: number, messages: DirectionMessages = messagesFor(undefined)): string | undefined {
  if (step.title) return step.title;
  switch (step.kind) {
    case "assessment":
      return step.subject ? messages.optionHeading(step.subject) : step.verdict ? messages.verdict[step.verdict] : undefined;
    case "reason":
      return messages.reasonHeading(ordinal);
    case "conclusion":
      return messages.conclusionHeading;
    case "knowledge":
      return messages.knowledgeHeading;
    case "given":
      return messages.givenHeading;
    default:
      return undefined;
  }
}

/**
 * 步骤 → 旁白措辞：content-model 只给事实（讨论对象 / 结论性质 / 理由 / 涉及的关系），怎么说由导演决定。
 * 结论步骤：「答案：B。理由」；评判步骤：「B 正确：理由」或「关键条件：理由」；知识点：列出涉及的概念；其余原样。
 */
export function narrationOf(
  step: Step,
  messages: DirectionMessages = messagesFor(undefined),
  contentModel?: ContentModel,
  knowledgeLimit: number = Number.POSITIVE_INFINITY
): string {
  const body = step.description ?? "";
  if (step.kind === "conclusion" && step.subject) return messages.answer(step.subject, body);
  if (step.verdict) return messages.judged(step.verdict, body, step.subject);
  if (step.kind === "knowledge" && !step.description && contentModel) {
    const labels = conceptLabelsOf(step, contentModel);
    const limited = labels.slice(0, Math.max(1, knowledgeLimit));
    return messages.knowledgeIntro(limited, limited.length < labels.length);
  }
  if (step.kind === "given" && !step.description) return messages.given((contentModel?.sections ?? []).map((section) => section.title));
  return step.description ?? step.title ?? "";
}

/** 各小问的结果：每问最后一步推导的公式与口语说明（复盘时逐问回顾）。 */
export function sectionResults(contentModel: ContentModel): Array<{ latex: string; say: string }> {
  return (contentModel.sections ?? []).flatMap((section) => {
    const last = (contentModel.steps ?? []).filter((s) => s.section === section.id && s.formula).at(-1);
    return last ? [{ latex: last.formula!, say: last.description ?? "" }] : [];
  });
}

/** 知识点步骤涉及的概念 id：按关系出现顺序去重。 */
function conceptIdsOf(step: Step, contentModel: ContentModel): string[] {
  const relations = new Map(contentModel.relations.map((r) => [r.id, r]));
  const ids = (step.relationRefs ?? []).flatMap((id) => {
    const r = relations.get(id);
    return r?.fromRef && r.toRef ? [r.fromRef, r.toRef] : [];
  });
  return [...new Set(ids)];
}

function conceptLabelsOf(step: Step, contentModel: ContentModel): string[] {
  const labelById = new Map(contentModel.entities.map((e) => [e.id, e.label ?? e.id]));
  return conceptIdsOf(step, contentModel).map((id) => labelById.get(id) ?? id);
}

/** 知识点逐条讲：有定义的概念各一句（名称 + 定义），按关系出现顺序；limit 控制细讲数量。 */
export function conceptLessons(
  step: Step,
  contentModel: ContentModel,
  messages: DirectionMessages,
  limit: number = Number.POSITIVE_INFINITY
): Array<{ id: string; text: string }> {
  const byId = new Map(contentModel.entities.map((e) => [e.id, e]));
  return conceptIdsOf(step, contentModel)
    .slice(0, limit)
    .flatMap((id) => {
      const entity = byId.get(id);
      return entity?.description ? [{ id, text: messages.concept(entity.label ?? id, entity.description) }] : [];
    });
}

/**
 * 规则匹配用的步骤文本：标题 + 事实（无事实时用旁白）。
 * 领域的角色 / 拆 beat 规则按它匹配（规则面向领域求解器的步骤名，如「移项」「验证」）。
 */
export function matchText(step: Step, heading: string | undefined, spoken: string): string {
  return `${heading ?? ""} ${step.description ?? spoken}`;
}
