import { z } from "zod";

/**
 * 补帧动画词汇：translate / rotate / scale / opacity / dashOffset / draw。
 * backOut 需要 runtime 支持；旧 runtime 按线性或忽略处理，画面退化但不报错。
 */

export const EasingSchema = z.enum(["linear", "easeOut", "easeInOut", "backOut"]);
export type Easing = z.infer<typeof EasingSchema>;

export const TweenPropertySchema = z.enum(["translate", "rotate", "scale", "opacity", "dashOffset", "draw"]);
export type TweenProperty = z.infer<typeof TweenPropertySchema>;

/** translate 用 {x,y}（偏移量），其余属性用 number。 */
export const TweenValueSchema = z.union([z.number(), z.object({ x: z.number(), y: z.number() })]);
export type TweenValue = z.infer<typeof TweenValueSchema>;

export const TweenKeyframeSchema = z.object({
  /** 全局时间轴毫秒。 */
  at: z.number(),
  value: TweenValueSchema,
  easing: EasingSchema.optional(),
});
export type TweenKeyframe = z.infer<typeof TweenKeyframeSchema>;

/**
 * 场景级动画轨道（authoring 声明）：`keyframes.at` 相对场景起点，毫秒。
 * compile 会加上场景起始时间，转成 playable 的全局 `tween` 条目。
 */
export const SceneAnimationTargetSchema = z.object({
  kind: z.enum(["node", "group"]),
  /** node：节点或子部件局部 id（可含 `#part`）；group：编组 id。 */
  id: z.string(),
});
export type SceneAnimationTarget = z.infer<typeof SceneAnimationTargetSchema>;

export const SceneAnimationSchema = z.object({
  target: SceneAnimationTargetSchema,
  property: TweenPropertySchema,
  /** rotate/scale 的中心（节点局部坐标；缺省 0,0）。 */
  pivot: z.object({ x: z.number(), y: z.number() }).optional(),
  keyframes: z.array(TweenKeyframeSchema).min(1),
});
export type SceneAnimation = z.infer<typeof SceneAnimationSchema>;


/* ---- AnimationPlan（场景级声明式动作） ---- */

const PointSchema = z.object({ x: z.number(), y: z.number() });

export const AnimationActionSchema = z.discriminatedUnion("kind", [
  z.object({
    id: z.string().optional(),
    kind: z.literal("show"),
    target: SceneAnimationTargetSchema,
    /** 相对场景起点（ms）。 */
    at: z.number(),
    duration: z.number().nonnegative().optional(),
    fade: z.number().nonnegative().optional(),
  }),
  z.object({
    id: z.string().optional(),
    kind: z.literal("hide"),
    target: SceneAnimationTargetSchema,
    at: z.number(),
    fade: z.number().nonnegative().optional(),
  }),
  z.object({
    id: z.string().optional(),
    kind: z.literal("highlight"),
    target: SceneAnimationTargetSchema,
    style: z.enum(["fill", "box", "underline"]),
    partId: z.string().optional(),
    at: z.number(),
    duration: z.number().nonnegative(),
  }),
  z.object({
    id: z.string().optional(),
    kind: z.literal("move"),
    target: SceneAnimationTargetSchema,
    from: PointSchema.optional(),
    to: PointSchema,
    at: z.number(),
    duration: z.number().nonnegative(),
  }),
  z.object({
    id: z.string().optional(),
    kind: z.literal("tween"),
    target: SceneAnimationTargetSchema,
    property: TweenPropertySchema,
    pivot: PointSchema.optional(),
    /** keyframes.at 相对场景起点。 */
    keyframes: z.array(TweenKeyframeSchema).min(1),
  }),
]);
export type AnimationAction = z.infer<typeof AnimationActionSchema>;

export const AnimationPlanSchema = z.object({
  schemaVersion: z.literal("animation-plan/1"),
  id: z.string().min(1),
  actions: z.array(AnimationActionSchema).default([]),
});
export type AnimationPlan = z.infer<typeof AnimationPlanSchema>;
