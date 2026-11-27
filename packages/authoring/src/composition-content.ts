import type {
  BeatPlan,
  ComponentSnapshot,
  ComposePropsContext,
  ComposePropsResult,
  ContentModel,
  DirectionPlan,
  FigurePlan,
  SceneDocument,
  Step,
} from "@aniany/contracts";
import { contentHash } from "@aniany/contracts/hash";
import { buildObjectScene } from "./composition-objects";

/**
 * composition 的「讲解内容」模块：按能力选组件、消费示意图计划、领域 props、标题带、相邻重复去重。
 */

export type DocumentNode = SceneDocument["scenes"][number]["nodes"][number];

/** 领域 props 构造器（DomainPack.composition.composeProps）：只为已选组件构造 props，不改变组件类型。 */
export type ComposePropsFn = (
  beat: BeatPlan,
  componentType: string,
  figurePlan?: FigurePlan,
  context?: ComposePropsContext
) => ComposePropsResult | undefined;

export const FALLBACK_CAPABILITY = "visual.text";
export const OBJECTS_CAPABILITY = "visual.objects";
export const PROCEDURE_STEP_CAPABILITY = "visual.procedure-step";
const EQUATION_CAPABILITY = "visual.equation.transform";
const STEPS_CAPABILITY = "visual.steps";

const PROCEDURE_KIND: Record<NonNullable<Step["kind"]>, "given" | "step" | "decision" | "result"> = {
  given: "given",
  assessment: "decision",
  reason: "step",
  derivation: "step",
  conclusion: "result",
  knowledge: "step",
};

/** 只有步骤事实时（没有流程图）也能生成步骤卡；详情来自 Step.description。 */
function procedureStepNode(beat: BeatPlan, contentModel: ContentModel, componentType: string): DocumentNode {
  const step = contentModel.steps?.find((item) => item.id === beat.contentStepRef);
  const title = step?.title?.trim() || step?.description?.trim() || beat.narration.text;
  const detail = step?.description?.trim();
  const narration = beat.narration?.text?.trim();
  return {
    id: `n-${beat.id}`,
    beatId: beat.id,
    componentType,
    props: {
      title,
      ...(detail && detail !== title && detail !== narration ? { detail } : {}),
      kind: PROCEDURE_KIND[step?.kind ?? "reason"],
      mode: contentModel.kind === "procedural" ? "procedure" : "solve",
    },
  };
}

/** 从 requiredCapabilities 挑选实现组件；找不到返回 gap。 */
export function selectComponentType(
  requiredCapabilities: string[],
  components: ComponentSnapshot
): { type: string; via: string } | { gap: string[] } {
  for (const capability of requiredCapabilities) {
    const manifest = components.components.find((c) => c.implements.includes(capability));
    if (manifest) return { type: manifest.type, via: capability };
  }
  const text = components.components.find((c) => c.implements.includes(FALLBACK_CAPABILITY));
  if (text) return { type: text.type, via: FALLBACK_CAPABILITY };
  return { gap: requiredCapabilities };
}

export interface ContentNodeContext {
  components: ComponentSnapshot;
  contentModel: ContentModel;
  composeProps?: ComposePropsFn;
  /** 解析器按 beat + 已选能力取示意图计划；没有产物时 undefined。 */
  planFor?: (capability: string) => FigurePlan | undefined;
  /** 解析器按槽位/目录过滤好的能力顺序；缺省用 beat 自带的。空数组 = 没有可用主画面能力（退文字）。 */
  requiredCapabilities?: string[];
  /** 本次运行是否有示意图计划（决定计划失败时退回文字，还是后续拍只讲旁白）。 */
  hasFigurePlans: boolean;
  sceneIndex: number;
  beatIndex: number;
  capabilityGaps: string[];
  notes: string[];
}

/** 一个 beat 的讲解内容节点；没有可画的内容时 undefined（旁白仍保留）。 */
export function contentNodeOf(beat: BeatPlan, ctx: ContentNodeContext): DocumentNode | undefined {
  const { components, capabilityGaps, notes } = ctx;
  // 用什么能力由导演决定（beat.visual.requiredCapabilities）；解析器可按槽位目录过滤后再传进来。
  const wanted = ctx.requiredCapabilities !== undefined ? ctx.requiredCapabilities : beat.visual.requiredCapabilities;
  const required = wanted.length > 0 ? wanted : [FALLBACK_CAPABILITY];
  let choice = selectComponentType(required, components);
  let objectProps: Record<string, unknown> | undefined;
  if (!("gap" in choice) && choice.via === OBJECTS_CAPABILITY) {
    const scene = buildObjectScene(beat, ctx.contentModel);
    if (scene) {
      objectProps = scene as unknown as Record<string, unknown>;
    } else {
      notes.push(`${OBJECTS_CAPABILITY}：没有足够的实体/关系，退回下一能力`);
      choice = selectComponentType(required.filter((capability) => capability !== OBJECTS_CAPABILITY), components);
    }
  }
  if ("gap" in choice) {
    capabilityGaps.push(...choice.gap);
    return { id: `n-${beat.id}`, beatId: beat.id, componentType: FALLBACK_CAPABILITY, props: { text: beat.narration.text } };
  }
  notes.push(`${choice.via} → ${choice.type}`);
  // 导演标为关键结果的 beat → 醒目的文字角色（样式由设计令牌决定）。
  const key = beat.visual.salience === "key";
  if (choice.via === EQUATION_CAPABILITY && beat.formula) {
    return {
      id: `n-${beat.id}`,
      beatId: beat.id,
      componentType: choice.type,
      props: { latex: beat.formula, ...(beat.transform ? { transform: beat.transform } : {}), ...(key ? { textRole: "formula.key" } : {}) },
    };
  }
  const manifest = components.components.find((c) => c.type === choice.type);
  if (manifest?.implements.includes(PROCEDURE_STEP_CAPABILITY)) {
    return procedureStepNode(beat, ctx.contentModel, choice.type);
  }
  // 示意图计划只给示意图组件消费，避免文本 beat 占掉整题唯一的图；按已选能力取对应产物。
  const plan = manifest?.semanticCategory === "diagram" ? ctx.planFor?.(choice.via) : undefined;
  const propsResult =
    objectProps ??
    ctx.composeProps?.(beat, choice.type, plan, { contentModel: ctx.contentModel, sceneIndex: ctx.sceneIndex, beatIndex: ctx.beatIndex });
  if (propsResult) {
    return { id: `n-${beat.id}`, beatId: beat.id, componentType: choice.type, props: propsResult as Record<string, unknown> };
  }
  // 没有可用 props（如示意图计划未生成 / 不合格 / 领域放弃）：退回文本，不丢这一拍的画面。
  const textType =
    components.components.find((c) => c.implements.includes(FALLBACK_CAPABILITY))?.type ?? FALLBACK_CAPABILITY;
  if (manifest?.semanticCategory === "diagram") {
    // 有整题图但这一拍没分到：图已在别处画，后续拍只讲旁白，不再垫文字卡。
    if (ctx.hasFigurePlans) return undefined;
    // 完全没图（模型未注入 / 失败 / 不合格）：退回文字，别让整拍空白。
    notes.push(`${choice.type}：没有可用的示意图计划，退回文字`);
  }
  return { id: `n-${beat.id}`, beatId: beat.id, componentType: textType, props: { text: beat.narration.text, ...(key ? { textRole: "body.key" } : {}) } };
}

/**
 * 文字卡：按能力是文本 / 要点卡片、且不是公式。contentNodeOf 给它们的内容就是旁白（原文或按句拆的要点），
 * 别的画面已能表达这一拍时，它只是把字幕再写一遍。
 */
export function isTextCard(node: DocumentNode, components: ComponentSnapshot): boolean {
  const manifest = components.components.find((c) => c.type === node.componentType);
  const textual = manifest ? manifest.implements.some((capability) => capability === FALLBACK_CAPABILITY || capability === STEPS_CAPABILITY) : node.componentType === FALLBACK_CAPABILITY;
  return textual && (node.props as { latex?: unknown }).latex === undefined;
}

/** 通用物体场景是同级兜底画面：已有更具体的情景浮层时本拍不再叠一层。 */
export function isObjectScene(node: DocumentNode, components: ComponentSnapshot): boolean {
  return components.components.find((c) => c.type === node.componentType)?.implements.includes(OBJECTS_CAPABILITY) ?? false;
}

/**
 * 相邻 beat 的视觉内容完全相同（同组件、同 props）时，后一个不再新建节点：画面沿用上一个，旁白照常。
 * 与组件类型无关（公式、文本、示意图同样适用），避免累积类模板出现重复的一行 / 一张卡。
 */
export function dropRepeatedVisuals<T extends { id: string; componentType: string; props: Record<string, unknown> }>(
  nodes: T[],
  notes: string[]
): T[] {
  const kept: T[] = [];
  let previousKey: string | undefined;
  for (const node of nodes) {
    const key = contentHash({ componentType: node.componentType, props: node.props });
    if (key === previousKey) {
      notes.push(`${node.id} 与上一节点视觉内容相同，沿用上一节点`);
      continue;
    }
    kept.push(node);
    previousKey = key;
  }
  return kept;
}

/**
 * 讲解模板的标题节点：取首个 beat 的标题（导演给的 heading；不产坐标，只标 region=title）。
 * 布局据此把标题放进顶部标题带；标题不参与 nodeBindings（覆盖率按 step→beat 追踪）。
 */
export function titleBandNode(
  scenePlan: DirectionPlan["scenes"][number],
  components: ComponentSnapshot,
  ordinal: number
): DocumentNode | undefined {
  const firstBeat = scenePlan.beats[0];
  if (!firstBeat) return undefined;
  const title = firstBeat.heading;
  if (!title) return undefined;
  const textType =
    components.components.find((c) => c.implements.includes(FALLBACK_CAPABILITY))?.type ?? FALLBACK_CAPABILITY;
  const stepNo = String(ordinal + 1).padStart(2, "0");
  return {
    id: `title-${scenePlan.id}`,
    beatId: firstBeat.id,
    componentType: textType,
    props: {
      text: `${stepNo} · ${title}`,
      // 只给语义角色，字号 / 字重 / 颜色由设计令牌的角色表决定。
      textRole: "scene-heading",
    },
    layoutIntent: { region: "title" },
  };
}
