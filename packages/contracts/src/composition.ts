import { z } from "zod";
import { AnimationPlanSchema, SceneAnimationSchema } from "./animation";
import { DiagnosticSchema } from "./diagnostic";
import { FillBlankSchema } from "./interaction-fill";
import { TextInteractionPayloadSchema } from "./interaction-text";
import { MatchItemSchema, MatchMappingSchema, MatchTargetSchema } from "./interaction-match";

/** 新视觉/文档模型：composition 的输出与 compile 的输入共用。 */

/** 主题令牌（不写像素 / 颜色值）。 */
export const ThemeRefSchema = z.object({
  id: z.string(),
});
export type ThemeRef = z.infer<typeof ThemeRefSchema>;

/** 资产引用：大对象存 AssetStore，Artifact 只放 assetId + contentHash。 */
export const AssetSchema = z.object({
  assetId: z.string(),
  contentHash: z.string(),
  aspectRatio: z.number().optional(),
});
export type Asset = z.infer<typeof AssetSchema>;

/**
 * 布局意图（LayoutIntent）：模板 / 槽位 / 区域，非坐标。
 * 根节点不写 x / y / width / height，尺寸由 compile 的 measure/layout 计算。
 */
export const LayoutIntentSchema = z
  .object({
    template: z.string().optional(),
    /**
     * 语义分区：标题带 / 内容带（缺省 content）/ 题板（整幕常驻的原题）/ 浮层（只在所属分镜显示、居中盖在本幕内容之上）/
     * 侧栏（与主内容并排、整幕常驻，如解题流程图；目前由 board 与 derivation 模板排侧栏，其余模板不排）。
     * 布局据此分区摆放，不写坐标。
     */
    region: z.enum(["title", "content", "board", "overlay", "aside"]).optional(),
    /**
     * 依附：本节点贴在同幕另一个节点的子部件上（如题板上的某段文字）。不参与模板排版，
     * 位置由宿主组件测量给出的 parts 决定；宿主常驻则本节点常驻，否则只在所属分镜显示。
     */
    attach: z.object({ node: z.string(), part: z.string() }).optional(),
    /** 界面层节点的屏幕位置：overlay = 屏幕居中的浮层；top-left = 左上角安全区。只对 SceneDocument.ui 的节点有效。 */
    uiSlot: z.enum(["overlay", "top-left"]).optional(),
    /** 幕内浮层的屏幕位置：center（缺省）/ bottom-left / bottom-right；只对 region=overlay 的节点有效。 */
    overlaySlot: z.enum(["center", "bottom-left", "bottom-right"]).optional(),
    /** 幕内浮层的额外缩放（相对常规浮层适配；1 = 不缩小）。只对 region=overlay 的节点有效。 */
    overlayScale: z.number().min(0.2).max(1).optional(),
    /** 浮层是否压暗底层（缺省 true）；false 用于角落里的辅助面板。只对 region=overlay 的节点有效。 */
    overlayDim: z.boolean().optional(),
    /** 所属 beat 结束时收起到另一个界面层节点的位置（缩小 + 移动后消失，目标节点随之出现）。 */
    collapseTo: z.string().optional(),
    /**
     * 界面层节点何时出现：beat = 所属 beat 开始时（缺省）；on-demand = 正常播放中不出现，只在点按展开时显示
     * （不压暗画面、不收起；展开时的压暗由交互负责）。只对 SceneDocument.ui 的节点有效。
     */
    appear: z.enum(["beat", "on-demand"]).optional(),
    slots: z.record(z.string(), z.unknown()).optional(),
    regions: z.array(z.unknown()).optional(),
    /** 内容尺寸意图：fill = 幕内只有一个内容节点时尽量填满内容区；缺省 natural。不写倍数，倍数由 layout 决定。 */
    contentFit: z.enum(["natural", "fill"]).optional(),
    /** 一屏放不下时：paginate = 翻页（缺省，幻灯片式）；pan = 大画布由相机取景。与宽度预算无关。 */
    overflow: z.enum(["paginate", "pan"]).optional(),
    /** 流式排列方式：inline = 行内排、排满换行（缺省）；column = 一行一条（列表）。 */
    arrange: z.enum(["inline", "column"]).optional(),
    /** 幕内节点原地替换（同一时刻只显示一个）；缺省累积显示。只对 flow 等累积模板有效。 */
    replace: z.boolean().optional(),
  })
  .passthrough();
export type LayoutIntent = z.infer<typeof LayoutIntentSchema>;

/**
 * 节点：组件类型 + props + layoutIntent + styleTokens。
 * 组件类型来自 ComponentCatalog，props 由 ComponentManifest 的 propsSchema 校验。
 * 节点 ID 场景局部有效，编译时加命名空间。
 */
export const NodeSchema = z.object({
  id: z.string(),
  componentType: z.string(),
  /** 所属 beat；缺省时兼容旧 id。 */
  beatId: z.string().optional(),
  props: z.record(z.string(), z.unknown()),
  layoutIntent: LayoutIntentSchema.optional(),
  styleTokens: z.record(z.string(), z.unknown()).optional(),
});
export type Node = z.infer<typeof NodeSchema>;

/**
 * 时间轴表达式（TimelineExpr）。
 * @deprecated 没有消费者：compile 按可见性信号、旁白分句、emphasis / partChanges 编排时间轴，不读 Beat.timeline。
 * 保留为可选字段以兼容旧文档，新文档不再写入。
 */
export const TimelineExprSchema: z.ZodType<unknown> = z.unknown();
export type TimelineExpr = unknown;

export const BeatSchema = z.object({
  id: z.string(),
  narration: z.object({
    text: z.string(),
    /** 分句后的字幕句（由 direction 透传；timeline 按句铺成独立时间轴条目）。 */
    sentences: z.array(z.string()).optional(),
    /** @deprecated 由 sentences（按句出现）与 partChanges.sentence 取代。 */
    cues: z.record(z.string(), z.string()).optional(),
  }),
  /** 整拍字幕是否显示；缺省显示。画面上已有同样文字时置 false，旁白仍保留给语音。 */
  subtitle: z.boolean().optional(),
  /** @deprecated 见 TimelineExprSchema；新文档不写。 */
  timeline: TimelineExprSchema.optional(),
  /** 本 beat 要强调的同幕节点（此前已出现的），怎么强调由 compile 决定（如标注重描一遍）。 */
  emphasis: z.array(z.string()).optional(),
  /**
   * 本 beat 里同幕节点子部件的显示 / 隐藏（`节点id#部件id`）：sentence = 在第几句旁白开始时（缺省第一句），
   * 同一句内按顺序依次出现。有 show 的子部件在出现前不可见。
   * group：同一句里同组的部件一起出现，组与组之间留出阅读的时间，按组号先后；
   * 不给 group 的部件仍逐个错开。用于需要成批出现的画面（如情景面板）。
   */
  partChanges: z
    .array(
      z.object({
        part: z.string(),
        action: z.enum(["show", "hide"]),
        sentence: z.number().int().min(0).optional(),
        group: z.number().int().min(0).optional(),
      })
    )
    .optional(),
  /**
   * 本 beat 突出的子部件（`节点id#部件id`）：同一节点声明的其它部件压暗，突出的保持原样；
   * 下一个不再突出的 beat 恢复。与 emphasis（重描）是两种意图，互不影响。
   */
  spotlight: z.array(z.string()).optional(),
});
export type Beat = z.infer<typeof BeatSchema>;

/** 场景变量（取值/范围待 compile/timeline 阶段细化）。 */
export const VariableSchema = z.object({ id: z.string() }).passthrough();
export type Variable = z.infer<typeof VariableSchema>;

/** 选择题的一个选项：指向场景节点的某个可寻址部件（题板的块）。 */
export const ChoiceOptionSchema = z.object({
  id: z.string().min(1),
  nodeId: z.string().min(1),
  part: z.string().min(1),
});
export type ChoiceOption = z.infer<typeof ChoiceOptionSchema>;

/** 场景级选择题：composition 的绑定产物（correct 引用 options.id）。 */
export const ChoiceInteractionSchema = z.object({
  id: z.string().min(1),
  kind: z.literal("choice"),
  options: z.array(ChoiceOptionSchema).min(2),
  correct: z.array(z.string().min(1)).min(1),
  /** 多选；缺省由 compile 按正确项数量推断。 */
  multiple: z.boolean().optional(),
  /** 在哪个 beat 结束时暂停等作答；缺省 = 选项宿主所在 beat。 */
  pauseBeat: z.string().optional(),
});
export type ChoiceInteraction = z.infer<typeof ChoiceInteractionSchema>;

/** 参数化节点的单个烘焙档：value = 参数值，props = 该档的节点 props。 */
export const SliderFrameSchema = z.object({
  value: z.number(),
  props: z.record(z.string(), z.unknown()),
});
export type SliderFrame = z.infer<typeof SliderFrameSchema>;

/** 场景级滑块：连续改变参数；具体几何由 frames 逐档烘焙。 */
export const SliderInteractionSchema = z.object({
  id: z.string().min(1),
  kind: z.literal("slider"),
  parameter: z.string().min(1),
  min: z.number(),
  max: z.number(),
  step: z.number().positive().optional(),
  value: z.number().optional(),
  nodeId: z.string().min(1),
  frames: z.array(SliderFrameSchema).min(2),
});
export type SliderInteraction = z.infer<typeof SliderInteractionSchema>;

/** 场景级填空：在指定 beat 结束时暂停，等一个或多个数字 / 文本答案。 */
export const FillInteractionSchema = z
  .object({
    id: z.string().min(1),
    kind: z.literal("fill"),
    /** 多空时给出；单空用下面的 input / answers。 */
    blanks: z.array(FillBlankSchema).min(2).optional(),
    input: z.enum(["number", "text"]).optional(),
    answers: z.array(z.string().min(1)).min(1).optional(),
    tolerance: z.number().nonnegative().optional(),
    label: z.string().optional(),
    unit: z.string().min(1).optional(),
    keypad: z.boolean().optional(),
    scoring: z.enum(["all", "partial"]).optional(),
    pauseBeat: z.string().min(1),
  })
  .superRefine((value, ctx) => {
    if (value.blanks) {
      if (value.input !== undefined || value.answers !== undefined) {
        ctx.addIssue({ code: z.ZodIssueCode.custom, message: "多空填空不能同时给 input / answers" });
      }
      return;
    }
    if (value.input === undefined || value.answers === undefined) {
      ctx.addIssue({ code: z.ZodIssueCode.custom, message: "填空需要 input / answers 或 blanks" });
    }
  });
export type FillInteraction = z.infer<typeof FillInteractionSchema>;

const AssignmentFields = {
  items: z.array(MatchItemSchema).min(2),
  targets: z.array(MatchTargetSchema).min(1),
  correct: MatchMappingSchema,
  label: z.string().optional(),
  pauseBeat: z.string().min(1),
} as const;

/** 场景级配对：点选条目 / 目标，提交整张 item→target 映射。 */
export const MatchInteractionSchema = z.object({
  id: z.string().min(1),
  kind: z.literal("match"),
  ...AssignmentFields,
});
export type MatchInteraction = z.infer<typeof MatchInteractionSchema>;

/** 场景级拖拽：同一张映射，renderer 用拖拽手势。 */
export const DragInteractionSchema = z.object({
  id: z.string().min(1),
  kind: z.literal("drag"),
  ...AssignmentFields,
});
export type DragInteraction = z.infer<typeof DragInteractionSchema>;

/** 场景级自由文字：暂停后收集一段文本，不强判对错。 */
export const TextInteractionSchema = TextInteractionPayloadSchema.omit({ pauseAt: true }).extend({
  id: z.string().min(1),
  kind: z.literal("text"),
  pauseBeat: z.string().min(1),
});
export type TextInteraction = z.infer<typeof TextInteractionSchema>;

export const InteractionSchema = z.discriminatedUnion("kind", [
  ChoiceInteractionSchema,
  SliderInteractionSchema,
  FillInteractionSchema,
  MatchInteractionSchema,
  DragInteractionSchema,
  TextInteractionSchema,
]);
export type Interaction = z.infer<typeof InteractionSchema>;

export const SceneSchema = z.object({
  id: z.string(),
  layout: LayoutIntentSchema,
  nodes: z.array(NodeSchema),
  beats: z.array(BeatSchema),
  /** 场景级编组：把多个节点放进一个可整体动画的组（跨节点整体移动/缩放）。 */
  groups: z
    .array(z.object({ id: z.string(), nodeIds: z.array(z.string()).min(1) }))
    .optional(),
  /** 场景级补间轨道（keyframes.at 相对场景起点毫秒）。 */
  animations: z.array(SceneAnimationSchema).optional(),
  /** 场景级声明式动作（show/hide/highlight/move/tween）。 */
  animation: AnimationPlanSchema.optional(),
  variables: z.array(VariableSchema).optional(),
  interactions: z.array(InteractionSchema).optional(),
});
export type Scene = z.infer<typeof SceneSchema>;

/** 界面层交互：点 trigger 节点 → 展开 targets（显示它们讲完时最终形成的样子），再点关闭。 */
export const UiInteractionSchema = z.object({
  id: z.string(),
  kind: z.literal("reveal"),
  trigger: z.string(),
  targets: z.array(z.string()).min(1),
});
export type UiInteraction = z.infer<typeof UiInteractionSchema>;

/**
 * 界面层（屏幕空间、跨幕常驻）：按钮、浮层等，不受相机影响。
 * 节点用 beatId 声明从哪个 beat 出现（可以是任意幕的 beat），出现后常驻到结束，除非声明 collapseTo。
 */
export const UiLayerSchema = z.object({
  nodes: z.array(NodeSchema),
  interactions: z.array(UiInteractionSchema).optional(),
});
export type UiLayer = z.infer<typeof UiLayerSchema>;

export const SceneDocumentSchema = z.object({
  schemaVersion: z.literal("2.0"),
  id: z.string(),
  language: z.string(),
  theme: ThemeRefSchema,
  assets: z.array(AssetSchema),
  scenes: z.array(SceneSchema),
  ui: UiLayerSchema.optional(),
});
export type SceneDocument = z.infer<typeof SceneDocumentSchema>;

/* ---- 绑定 sidecar ---- */

/** node → semanticRef（跨阶段绑定用语义 ID，不用 nodeId）。beatId 用于 contentStep→beat→node 追踪。 */
export const NodeBindingSchema = z
  .object({
    nodeId: z.string(),
    semanticRef: z.string(),
    beatId: z.string().optional(),
  })
  .passthrough();
export type NodeBinding = z.infer<typeof NodeBindingSchema>;

/** beat → teachingStep / state / transition。 */
export const BeatBindingSchema = z
  .object({
    beatId: z.string(),
    teachingStepRef: z.string().optional(),
    stateRef: z.string().optional(),
    transitionRef: z.string().optional(),
  })
  .passthrough();
export type BeatBinding = z.infer<typeof BeatBindingSchema>;

export const InteractionBindingSchema = z
  .object({
    interactionId: z.string(),
    interactionPlanRef: z.string().optional(),
  })
  .passthrough();
export type InteractionBinding = z.infer<typeof InteractionBindingSchema>;

/**
 * 组合报告：能力缺口 / 选择理由，诊断用。
 * bindings / visualIdentities / compositionPlans 分开放，不合并成单一对象。
 */
export const CompositionReportSchema = z
  .object({
    capabilityGaps: z.array(z.string()).optional(),
    selectionNotes: z.array(z.string()).optional(),
  })
  .passthrough();
export type CompositionReport = z.infer<typeof CompositionReportSchema>;

/**
 * SceneRepresentation：composition 阶段的输出。
 * document 是视觉权威结构；bindings 与诊断信息分开放。
 */
export const StagingDecisionReportSchema = z.object({
  scope: z.string(),
  chosen: z.object({ grammar: z.string(), layout: z.string() }),
  rejected: z.array(z.object({ candidate: z.string(), reason: z.string() })),
  constraints: z.array(z.string()),
});
export type StagingDecisionReport = z.infer<typeof StagingDecisionReportSchema>;

export const StagingReportSchema = z.object({
  version: z.literal(1),
  decisions: z.array(StagingDecisionReportSchema),
  diagnostics: z.array(DiagnosticSchema),
});
export type StagingReport = z.infer<typeof StagingReportSchema>;

export const SceneRepresentationSchema = z.object({
  schemaVersion: z.literal("scene-representation/2"),
  id: z.string(),
  directionPlanRef: z.string(),
  contentModelRef: z.string(),
  document: SceneDocumentSchema,
  nodeBindings: z.array(NodeBindingSchema),
  beatBindings: z.array(BeatBindingSchema),
  interactionBindings: z.array(InteractionBindingSchema),
  compositionReport: CompositionReportSchema,
  stagingReport: StagingReportSchema.optional(),
});
export type SceneRepresentation = z.infer<typeof SceneRepresentationSchema>;
