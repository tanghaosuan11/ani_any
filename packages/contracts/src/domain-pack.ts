import type { ProblemFrame } from "./knowledge";
import type { BeatPlan, InteractionIntent, ScenePlan } from "./direction";
import type { FigurePlan } from "./figure";
import type { ContentModel, Step } from "./content-model";

/**
 * DomainPack：领域扩展的最小单位。
 *
 * 新增学科只实现 DomainPack，不改 Orchestrator / compile / runtime。
 * 没有求解器时 semantic 可缺省，内容走 narrative。
 * semantic 和 direction 只提供策略数据，Director / content-model 不写死学科逻辑。
 */

/** step N 的 term 到 step N+1 对应 term 的映射，用于符号级 morph。 */
export interface TermMapping {
  /** step N 的 term 文本。 */
  from: string;
  /** step N+1 的 term 文本。 */
  to: string;
  kind: "same" | "sign-flip" | "combine" | "divide" | "appear" | "vanished";
}

/** 一步的符号变换（保持、移项变号、合并、除以）。 */
export interface StepTransform {
  mapping: TermMapping[];
}

/** 确定性求解器。提供时 ContentModel.kind 为 computed，否则走 narrative。 */
export interface SemanticSolution {
  /** 领域载荷：只被对应 DomainPack 的 Composer 读取。 */
  payload: unknown;
  /** 求解步骤：content-model 可据此生成通用 Step。formula 是结构化 latex（供公式渲染/符号动画）。 */
  steps?: Array<{ title?: string; description?: string; formula?: string; transform?: StepTransform }>;
}

export interface SemanticProvider {
  readonly id: string;
  readonly version: string;
  /** 领域求解：domainInput → SemanticSolution。纯函数、确定性。 */
  solve(input: unknown): SemanticSolution;
}

/* ---- DirectionPolicy（direction，供 Director 消费）---- */

/** 问题意图（复用 knowledge 的 ProblemFrame.intent）。 */
export type Intent = ProblemFrame["intent"];

/** 讲解角色（复用 direction 的 ScenePlan.role）。 */
export type SceneRole = ScenePlan["role"];

/** 步骤到讲解角色的分类规则。按顺序匹配，首条命中生效。 */
export interface RoleRule {
  role: SceneRole;
  match: string;
}

/** 拆 beat 规则：命中时把一个 step 拆成多个子 beat。 */
export interface BeatSplitRule {
  /** 匹配 step 标题或描述的正则。 */
  match: string;
  /** 拆分方式：titles = 用 titles 模板；clauses = 按句内分句符（，；,;）切 description。 */
  mode: "titles" | "clauses";
  /** mode=titles 时的子旁白标题，支持 "{title}" / "{description}" 占位。 */
  titles?: string[];
  /** 只对带 Step.transform 的步骤生效，避免误拆普通理由中的「合并」等字样。 */
  transformOnly?: boolean;
}

/** 视觉规则：按步骤事实选择主画面能力（如含「电路」的步骤用电路图，含「受力」的用受力图）。 */
export interface VisualRule {
  when: {
    /** 步骤类别（given / reason / derivation / conclusion / ...）。 */
    kind?: Step["kind"];
    hasFormula?: boolean;
    hasTransform?: boolean;
    /** 匹配 step.title + step.description 的正则（有序首命中）。 */
    match?: string;
  };
  /** 有序能力偏好；只保留能力快照里有的。 */
  capabilities: string[];
}

/** 交互插入规则：满足条件时给 beat 附加交互意图（targetRefs 由 Director 从 contentModel.target 推导）。 */
export interface InteractionRule {
  /** 触发条件：beat 的讲解角色（缺省任意角色）。 */
  role?: SceneRole;
  /** 触发条件：问题意图（缺省任意意图）。 */
  intent?: Intent;
  purpose: InteractionIntent["purpose"];
  learnerAction: InteractionIntent["learnerAction"];
  requiredCapabilities: string[];
}

/** 练习生成策略：控制自动插入的作答交互；教学脚本未显式配置时不生成（只展示内容）。 */
export interface PracticePolicy {
  /** 选择题作答；off = 只展示选项，不生成选择交互。 */
  choice?: "auto" | "off";
  /** 计算题最终答案填空；off = 不自动生成。 */
  fill?: "auto" | "off";
  /** 知识型课程的概念配对；match / drag 二选一，off = 不生成。 */
  assignment?: "match" | "drag" | "off";
  /** 非计算题的开放作答；off = 不生成。 */
  text?: "auto" | "off";
}

/**
 * 讲解策略（direction）。纯数据，由 Director 的规划器解释。
 * 除 id/version 外均可选；缺省时使用内置默认策略。
 */
export interface DirectionPolicy {
  readonly id: string;
  readonly version: string;
  /** intent 到参考幕结构（角色顺序）的映射，仅用于 narrative 评分。 */
  arcs?: Partial<Record<Intent, SceneRole[]>>;
  /** 默认幕结构（intent 未命中 arcs 时）。 */
  defaultArc?: SceneRole[];
  /** 有序步骤角色分类规则（首命中）。 */
  roleRules?: RoleRule[];
  /** 非公式步骤使用的默认视觉能力（如 ["visual.diagram.circuit"]）；与能力快照取交集，缺省 visual.text。 */
  visualCapabilities?: string[];
  /** 对普通文本 / 步骤拍优先尝试通用物体卡片场景；语义不足时自动退回 steps/text。 */
  objectScenes?: boolean;
  /** 按步骤事实覆盖默认视觉能力（有序首命中；如电路 / 受力同课时按步骤选图）。 */
  visualRules?: VisualRule[];
  /** 拆 beat 规则。 */
  beatSplitRules?: BeatSplitRule[];
  interactionRules?: InteractionRule[];
  /** 自动练习生成策略（填空 / 概念配对）。 */
  practice?: PracticePolicy;
  /** 讲解前先介绍知识点（kind=knowledge 的步骤放在最前）；缺省 false：不讲知识点步骤。 */
  introduceKnowledge?: boolean;
  /** 对 unverified / assumption 主张加限定措辞；缺省 false，旧运行保持原样。 */
  hedgeUnverified?: boolean;
  limits?: { maxBeatsPerScene?: number; maxScenes?: number; maxKnowledgeConcepts?: number };
}

/** 领域组合器：把能力映射到组件或模板，供 composition 调用。 */

/** composeProps 的上下文，提供整题内容和 beat 位置。 */
export interface ComposePropsContext {
  contentModel: ContentModel;
  sceneIndex: number;
  beatIndex: number;
}

/** composeProps 返回已选组件的 props，不改变组件类型。 */
export type ComposePropsResult = Record<string, unknown>;

export interface DomainComposer {
  readonly id: string;
  readonly version: string;
  /** 场景布局策略（声明式）：composition 据此把每个 scene 落到 template + 画布宽度预算。缺省走通用默认。 */
  layout?: LayoutPolicy;
  /**
   * 图元 spotlight 的角色词（role → 旁白里可能出现的词）；不改图元 label。
   * 例如力学：gravity → ["重力"]，normal → ["支持力"]。
   */
  figureAliases?: Record<string, string[]>;
  /** 把 beat 映射成已选组件的 props。返回 undefined 时 composition 使用通用文本。 */
  composeProps?(
    beat: BeatPlan,
    componentType: string,
    figurePlan?: FigurePlan,
    context?: ComposePropsContext
  ): ComposePropsResult | undefined;
}

/* ---- LayoutPolicy（composition，供 composition 消费）---- */

/** 内容建模类型（复用 ContentModel.kind）。 */
export type ContentKind = "computed" | "narrative" | "procedural" | "comparative";

/** 场景布局意图（纯数据，无几何）：原样写入 scene.layout，由 compile 的布局消费。 */
export interface SceneLayoutRule {
  /**
   * derivation：推导板书（逐行堆叠、按等号对齐、旧行变淡）；board：题板铺满常驻，讲解靠标注与旁白；
   * compare：对比双栏；table：等宽表格；timeline：左右交替的时间轴。
   */
  template: "center" | "lecture" | "flow" | "grid" | "derivation" | "board" | "compare" | "table" | "timeline";
  /** table 的列数（缺省 2）；只对 table 生效。 */
  columns?: number;
  /** timeline 中间留出的走廊宽度（缺省 96）；只对 timeline 生效。 */
  gutter?: number;
  /** 内容尺寸意图（写入 scene.layout.contentFit）：fill = 单个内容节点尽量填满内容区。 */
  contentFit?: "natural" | "fill";
  /** 一屏放不下时的处理（写入 scene.layout.overflow）：paginate 翻页（缺省）/ pan 大画布 + 相机取景。 */
  overflow?: "paginate" | "pan";
  /** 流式排列方式（写入 scene.layout.arrange）：inline 行内排（缺省）/ column 一行一条。 */
  arrange?: "inline" | "column";
  /**
   * 画布宽度预算，最终画布仍由 compile 按内容 bbox 推导：
   * number 为像素；viewport 为视口宽；wide 为视口宽 2 倍；auto 或缺省为视口宽。
   */
  widthBudget?: number | "viewport" | "wide" | "auto";
}

export type LayoutTemplate = SceneLayoutRule["template"];

/** 命中条件（各字段均为可选，全部匹配才命中；有序、首命中）。 */
export interface LayoutRuleWhen {
  role?: SceneRole;
  contentKind?: ContentKind;
  intent?: Intent;
  /** 该 scene 是否含公式 beat（公式推导通常原地演变）。 */
  hasFormula?: boolean;
  /** 该 scene 是否有以讲解材料为画面主体的 beat（BeatPlan.visual.focus = material）。 */
  hasMaterial?: boolean;
  /** 该 scene 是否在讲参考内容（知识点，BeatPlan.visual.reference）。 */
  hasReference?: boolean;
  /** 内容明确要求的结构化版式（ContentModel.layout）。 */
  layout?: "table" | "compare" | "timeline";
}

export interface LayoutRule {
  when: LayoutRuleWhen;
  /** 布局意图（进文档，给 compile）。 */
  layout: SceneLayoutRule;
  /**
   * 组合选项（不进文档，给 composition）：该幕带标题带 → 用首个 beat 的 heading 生成标题节点（region=title）。
   * 由规则声明，composition 不按模板名推断；缺省规则不带标题带（需要时加一条 when: {} 的兜底规则）。
   */
  titleBand?: boolean;
}

/**
 * 布局策略（composition）。composition 据此解析每个 scene 的 template 和宽度预算，
 * compile 再计算实际画布与相机取景。策略不含坐标。
 */
export interface LayoutPolicy {
  readonly id: string;
  readonly version: string;
  default: SceneLayoutRule;
  rules?: LayoutRule[];
}



/** 领域包：包含求解、导演策略和组合能力。覆盖检查是通用横向阶段。 */
export interface DomainPack {
  id: string;
  version: string;
  semantic?: SemanticProvider;
  direction: DirectionPolicy;
  composition: DomainComposer;
}
