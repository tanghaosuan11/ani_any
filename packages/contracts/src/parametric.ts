import { z } from "zod";

/**
 * 参数化几何：compile 烘焙参数档，runtime 只存参数值，renderer 只换 pathD。
 * 第一版只做 baked；expression 需要共享数学求值器，后置。
 */

export const BakedParametricCurveSchema = z.object({
  kind: z.literal("baked"),
  /** 对应的 runtime 参数名（与 slider payload 的 parameter 一致）。 */
  parameter: z.string().min(1),
  samples: z
    .array(z.object({ parameter: z.number(), path: z.string().min(1) }))
    .min(2),
});
export type BakedParametricCurve = z.infer<typeof BakedParametricCurveSchema>;

export const ParametricCurveSchema = z.discriminatedUnion("kind", [BakedParametricCurveSchema]);
export type ParametricCurve = z.infer<typeof ParametricCurveSchema>;
