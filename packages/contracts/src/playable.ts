import { z } from "zod";
import { ThemeRefSchema } from "./composition";
import { KernelSceneSchema } from "./shape-kernel";
import { EasingSchema, TweenKeyframeSchema, TweenPropertySchema } from "./animation";
import { InteractionEffectBindingSchema } from "./effect";

/**
 * 运行时可播放数据（playable）。
 *
 * 这是 compile（engine）与 runtime/renderer 之间的合同：renderer/player 只依赖
 * 这份 playable，不回看任何上游（不回看上游阶段）。视觉部分是一棵内核树（shape-kernel），
 * 组件在 compile 阶段已被展开，renderer 只认内核，不认 componentType。
 */

/* ---- 补帧动画（tween / morph）---- */

/**
 * 属性轨道补间（补帧）：单一播放头，按 t 在关键帧间插值。
 * translate 是偏移量（叠加在节点布局位置之上），rotate/scale 绕 pivot（节点局部坐标，默认原点）。
 */
export const TweenEntrySchema = z.object({
  kind: z.literal("tween"),
  sceneId: z.string(),
  beatId: z.string(),
  nodeId: z.string(),
  property: TweenPropertySchema,
  /** rotate/scale 的旋转/缩放中心（节点局部坐标；缺省 0,0）。 */
  pivot: z.object({ x: z.number(), y: z.number() }).optional(),
  keyframes: z.array(TweenKeyframeSchema).min(1),
});
export type TweenEntry = z.infer<typeof TweenEntrySchema>;

/** 形状补间（path morph）：d 由编译期烘焙，运行时只插值/切换。 */
export const MorphEntrySchema = z.object({
  kind: z.literal("morph"),
  sceneId: z.string(),
  beatId: z.string(),
  nodeId: z.string(),
  keyframes: z.array(z.object({ at: z.number(), d: z.string(), easing: EasingSchema.optional() })).min(1),
});
export type MorphEntry = z.infer<typeof MorphEntrySchema>;

/** 扁平时间轴条目（单一播放头）。 */
export const TimelineEntrySchema = z.discriminatedUnion("kind", [
  z.object({
    kind: z.literal("show"),
    sceneId: z.string(),
    beatId: z.string(),
    nodeId: z.string(),
    at: z.number(),
    duration: z.number(),
    /** 渐显时长：给出时 opacity 在 fade 内 0→1，缺省瞬现。 */
    fade: z.number().optional(),
  }),
  z.object({
    kind: z.literal("narration"),
    sceneId: z.string(),
    beatId: z.string(),
    /** 句子在该 beat 内的序号（字幕一句一句显示）。 */
    sentenceIndex: z.number(),
    at: z.number(),
    duration: z.number(),
    text: z.string(),
    /** false = 画面已有同样文字，字幕不重复显示；text 仍保留给语音。 */
    subtitle: z.boolean().optional(),
  }),
  z.object({
    kind: z.literal("highlight"),
    sceneId: z.string(),
    beatId: z.string(),
    nodeId: z.string(),
    /** 高亮样式：fill 背景 / box 边框 / underline 下划线。 */
    style: z.enum(["fill", "box", "underline"]),
    /** 可选：目标子部件（term/segment id），缺省高亮整个节点。 */
    partId: z.string().optional(),
    at: z.number(),
    duration: z.number(),
  }),
  z.object({
    kind: z.literal("hide"),
    sceneId: z.string(),
    beatId: z.string(),
    nodeId: z.string(),
    at: z.number(),
    /** 渐隐时长：给出时 opacity 在 fade 内 1→0，缺省瞬隐。 */
    fade: z.number().optional(),
  }),
  z.object({
    kind: z.literal("move"),
    sceneId: z.string(),
    beatId: z.string(),
    nodeId: z.string(),
    /** 起点（缺省用节点当前布局位置）。跨公式 morph 时用旧 term 位置作为起点滑入。 */
    from: z.object({ x: z.number(), y: z.number() }).optional(),
    /** 目标位置（layout 坐标），从当前位置平滑过渡。 */
    to: z.object({ x: z.number(), y: z.number() }),
    at: z.number(),
    duration: z.number(),
    /** 缓动：linear/easeOut/easeInOut；缺省 linear。仅影响渲染插值，不改 progress 语义。 */
    easing: EasingSchema.optional(),
  }),
  TweenEntrySchema,
  MorphEntrySchema,
]);
export type TimelineEntry = z.infer<typeof TimelineEntrySchema>;

/** 输出视口（Screen 空间的尺寸）。相机取景框。 */
export const ViewportSchema = z.object({ width: z.number(), height: z.number() });
export type Viewport = z.infer<typeof ViewportSchema>;

/**
 * 相机关键帧（正交）。
 *
 * `{cx,cy}` 是视口中心在世界坐标中的位置，`zoom` 是 world→screen 缩放。
 * screen = (world - c) * zoom + viewport/2。
 * 缺省 `camera` 字段 = identity（1:1，兼容旧 playable）。
 */
export const CameraKeyframeSchema = z.object({
  at: z.number(),
  cx: z.number(),
  cy: z.number(),
  zoom: z.number(),
  easing: EasingSchema.optional(),
  /** true = 在此帧硬切（场景边界），不与上一帧插值。 */
  cut: z.boolean().optional(),
});
export type CameraKeyframe = z.infer<typeof CameraKeyframeSchema>;

/**
 * 命中区域：compile 按排版结果给出的矩形，runtime 只做「矩形 + 相机变换」的命中测试。
 * screen = 视口像素（界面层，不受相机影响）；world = 场景世界坐标（随相机换算）。
 * 不让 runtime 按节点几何自己推算：文字 / 公式的实际宽度取决于字体，各平台推算会不一致。
 */
export const HitAreaSchema = z.object({
  x: z.number(),
  y: z.number(),
  width: z.number(),
  height: z.number(),
  space: z.enum(["screen", "world"]),
});
export type HitArea = z.infer<typeof HitAreaSchema>;

/**
 * 界面交互：点击 trigger 节点 → 把 targets 子树「冻结」在 freezeAt 时刻的样子显示（再点一次关闭）。
 * 冻结时刻由 compile 给出（如知识卡片讲完、收起之前的最终样子），runtime 不认具体内容。
 */
export const PlayableInteractionSchema = z.object({
  id: z.string(),
  kind: z.literal("reveal"),
  trigger: z.string(),
  targets: z.array(z.string()).min(1),
  freezeAt: z.number(),
  /** 展开期间变淡的节点与不透明度（如浮层下面的幕）；由 compile 给出，runtime 不认具体内容。 */
  dim: z.object({ nodeIds: z.array(z.string()), opacity: z.number() }).optional(),
  /** 命中区域（hitAreas.targets 与 targets 一一对应）；缺省 = 旧 playable，播放端按自己的元素点击兜底。 */
  hitAreas: z.object({ trigger: HitAreaSchema, targets: z.array(HitAreaSchema) }).optional(),
  /** 展开 / 收起时要执行的效果；runtime 执行，renderer 只画结果。 */
  effects: z.array(InteractionEffectBindingSchema).optional(),
});
export type PlayableInteraction = z.infer<typeof PlayableInteractionSchema>;

import { PlayableInteractionEnvelopeSchema } from "./interaction";
import { ParametricCurveSchema } from "./parametric";

export const PlayableDocumentSchema = z.object({
  schemaVersion: z.literal("playable/2"),
  documentId: z.string(),
  theme: ThemeRefSchema,
  /** 视觉内核树（root 为 group）。timeline 的 show nodeId 引用内核节点的 id。 */
  scene: KernelSceneSchema,
  timeline: z.array(TimelineEntrySchema),
  duration: z.number(),
  /** 输出视口；缺省时 renderer 视作无相机（1:1，兼容旧 playable）。 */
  viewport: ViewportSchema.optional(),
  /** 相机关键帧轨道；缺省 = identity。 */
  camera: z.array(CameraKeyframeSchema).optional(),
  /** 屏幕空间元素（字幕等，不受相机影响）相对主题字号的缩放，由 compile 给出；缺省 1。 */
  uiScale: z.number().positive().optional(),
  /** 界面层内核树（屏幕空间，坐标为视口像素，不受相机影响）：按钮、浮层等。timeline 同样按 id 引用。 */
  ui: KernelSceneSchema.optional(),
  /** 界面交互（点击展开等）；缺省 = 无交互。 */
  interactions: z.array(PlayableInteractionSchema).optional(),
  /**
   * 播放这份课程需要的特性（见 playableFeatures）；播放端按名比对自己的支持清单，缺了就提示更新，不报错。
   * 缺省（旧 playable）= 没有声明要求。
   */
  requires: z.array(z.string()).optional(),
});
export type PlayableDocument = z.infer<typeof PlayableDocumentSchema>;

/** playable/3：交互换成信封（kind + schemaVersion + feature + payload），旧的 reveal 留在 playable/2。 */
export const PlayableDocumentV3Schema = PlayableDocumentSchema.omit({ schemaVersion: true, interactions: true }).extend({
  schemaVersion: z.literal("playable/3"),
  interactions: z.array(PlayableInteractionEnvelopeSchema).optional(),
  /** 参数化节点：内核 path 节点 id → 烘焙档；runtime 只存参数，renderer 换 pathD。 */
  parametric: z.record(z.string(), ParametricCurveSchema).optional(),
});
export type PlayableDocumentV3 = z.infer<typeof PlayableDocumentV3Schema>;

export type AnyPlayableDocument = PlayableDocument | PlayableDocumentV3;
