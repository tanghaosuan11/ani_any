import { z } from "zod";

/**
 * 交互效果词汇：只描述「状态变化如何影响画面」，不引入第二条时间轴。
 * 参数控制用 set(parameter)，不直接改 scene 几何。
 */

function nodeEffect(kind: "show" | "hide" | "highlight" | "pulse") {
  return z.object({ kind: z.literal(kind), nodeIds: z.array(z.string().min(1)).min(1) });
}

export const EffectSchema = z.discriminatedUnion("kind", [
  nodeEffect("show"),
  nodeEffect("hide"),
  nodeEffect("highlight"),
  nodeEffect("pulse"),
  z.object({
    kind: z.literal("set"),
    target: z.string().min(1),
    property: z.enum(["parameter", "opacity", "path"]),
    value: z.union([z.number(), z.string(), z.boolean()]),
  }),
  z.object({
    kind: z.literal("tween"),
    target: z.string().min(1),
    property: z.enum(["parameter", "opacity"]),
    to: z.number(),
    durationMs: z.number().positive().optional(),
  }),
]);
export type Effect = z.infer<typeof EffectSchema>;

/** 交互事件 → 效果：runtime 负责执行，renderer 不解释效果语义。 */
export const InteractionEffectBindingSchema = z.object({
  when: z.enum(["open", "close", "select", "submit", "correct", "wrong"]),
  effects: z.array(EffectSchema).min(1),
});
export type InteractionEffectBinding = z.infer<typeof InteractionEffectBindingSchema>;
