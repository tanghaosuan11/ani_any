import { z } from "zod";

/**
 * 锚点：连线端点的语义引用（node + side + offset）。
 * 解析与路由在 compile 的 layout 阶段完成；内核里只留路由后的 path。
 */

export const SIDES = ["top", "bottom", "left", "right"] as const;
export type Side = (typeof SIDES)[number];
export const SideSchema = z.enum(SIDES);

/** 连线端点的锚点引用：指向「节点 + 边 + 偏移」。 */
export const AnchorRefSchema = z.object({
  nodeId: z.string(),
  /** 缺省 = auto：路由时按相对位置选最优边。 */
  side: SideSchema.optional(),
  /** 0..1 沿该边的位置，默认 0.5（中点）。 */
  offset: z.number().min(0).max(1).optional(),
});
export type AnchorRef = z.infer<typeof AnchorRefSchema>;
