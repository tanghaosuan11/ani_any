import { defaultLayoutPolicy } from "@aniany/core";
import type { BeatPlan, ComposePropsContext, DomainPack, FigurePlan } from "@aniany/contracts";

/**
 * 通用文字/结论 DomainPack（无确定性求解器）。
 *
 * 用于法律、历史、语言、概念解释等：content-model 消费 knowledge.conclusion，
 * 生成“理由 + 结论”步骤。与 algebra 分离。
 */


/**
 * 要点卡片的标题：优先用步骤描述里的短引导词（「定义要点：」→「定义要点」），
 * 否则用 beat 自己的 heading；结论固定用 heading，不把「机会成本是」这种半句当标题。
 */
function stepHeading(
  beat: BeatPlan,
  step: { kind?: string; description?: string } | undefined
): { title?: string; lead?: string } {
  if (!step || step.kind === "conclusion") return { ...(beat.heading ? { title: beat.heading } : {}) };
  const lead = step.description?.match(/^([^：:]{2,10})[：:]/)?.[1]?.trim();
  if (lead) return { title: lead, lead };
  return { ...(beat.heading ? { title: beat.heading } : {}) };
}

/** 多句讲解 → 要点卡片；单句仍走普通文本（避免每句都变成孤立 bullet）。 */
function stepsProps(
  beat: BeatPlan,
  componentType: string,
  context?: ComposePropsContext
): Record<string, unknown> | undefined {
  if (componentType !== "steps") return undefined;
  const sentences = (beat.narration.sentences && beat.narration.sentences.length > 0
    ? beat.narration.sentences
    : [beat.narration.text]
  )
    .map((sentence) => sentence.trim())
    .filter((sentence) => sentence.length > 0);
  if (sentences.length < 2) return undefined;
  const step = context?.contentModel.steps?.find((candidate) => candidate.id === beat.contentStepRef);
  const { title, lead } = stepHeading(beat, step);
  // 标题已经带了引导词，首句不再重复「应用示例：」。
  const items = sentences.map((sentence, index) => {
    if (index !== 0 || !lead) return sentence;
    const prefix = `${lead}：`;
    const prefixAscii = `${lead}:`;
    if (sentence.startsWith(prefix)) return sentence.slice(prefix.length).trim();
    if (sentence.startsWith(prefixAscii)) return sentence.slice(prefixAscii.length).trim();
    return sentence;
  });
  return { ...(title ? { title } : {}), items: items.some((item) => item.length > 0) ? items : sentences };
}

/** 几何图：把该步骤的结构化几何事实原样交给 geometry 组件。 */
function geometryProps(beat: BeatPlan, componentType: string, context?: ComposePropsContext): Record<string, unknown> | undefined {
  if (componentType !== "geometry" || !context) return undefined;
  const fact = context.contentModel.geometry?.find((candidate) => candidate.stepRef === beat.contentStepRef);
  if (!fact) return undefined;
  const { stepRef, ...props } = fact;
  return props;
}

/** 坐标图：把该步骤的结构化坐标事实原样交给 plot 组件（刻度/坐标由引擎算）。 */
function plotProps(beat: BeatPlan, componentType: string, context?: ComposePropsContext): Record<string, unknown> | undefined {
  if (componentType !== "plot" || !context) return undefined;
  const plot = context.contentModel.plots?.find((fact) => fact.stepRef === beat.contentStepRef);
  if (!plot) return undefined;
  if (plot.kind !== "cartesian" || !plot.parameter || !plot.frames) return { ...plot };
  // 参数化：静态节点画初值档，其余档交给 composition 的 slider frames。
  const { parameter, frames, ...base } = plot;
  const initialValue = parameter.value ?? frames[0]!.value;
  const frame = frames.find((candidate) => candidate.value === initialValue) ?? frames[0]!;
  return { ...base, curves: frame.curves };
}

/**
 * 通用讲解的组件编排：多句讲解 → 要点卡片；单句回退文本；有坐标事实 → 坐标图。
 * （概念关系由 composition 放进知识卡片，关系图在卡片内生成，这里不单独画。）
 */
function generalComposeProps(beat: BeatPlan, componentType: string, _figurePlan?: FigurePlan, context?: ComposePropsContext): Record<string, unknown> | undefined {
  return geometryProps(beat, componentType, context) ?? stepsProps(beat, componentType, context) ?? plotProps(beat, componentType, context);
}

export const generalDomainPack: DomainPack = {
  id: "general",
  version: "1",
  // 通用讲解优先用「要点卡片」；
  // 先讲本题涉及的知识点（概念与关系，单独一步，呈现为可回看的知识卡片）。
  // 知识图是结构参考：最多细讲 3 个概念，其余概念只出现在图里，完整定义留在回看卡。
  direction: {
    id: "general.direction",
    version: "1",
    visualCapabilities: ["visual.steps"],
    introduceKnowledge: true,
    objectScenes: true,
    limits: { maxKnowledgeConcepts: 3 },
  },
  composition: {
    id: "general.composition",
    version: "1",
    // 通用文字默认 flow 累积（一屏一页、放不下翻页），避免一句一屏；大画布模式未启用，不用 wide。
    layout: {
      ...defaultLayoutPolicy,
      id: "general.layout",
      default: { template: "flow", widthBudget: "viewport", arrange: "column" },
    },
    composeProps: generalComposeProps,
  },
};
