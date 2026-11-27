import { z } from "zod";

/**
 * 运行时交互状态：可序列化，「时间 + state → 画面」可复现。
 * renderer 不持有业务状态；跳转不触发暂停。
 */

export const RuntimeStateSchema = z.object({
  version: z.literal(1),
  revealed: z.array(z.string()),
  answers: z.record(z.string(), z.array(z.string())),
  submitted: z.array(z.string()),
  parameters: z.record(z.string(), z.number()),
  /** 配对题：interactionId → 条目 → 目标；可选，旧状态没有。 */
  assignments: z.record(z.string(), z.record(z.string(), z.string())).optional(),
});
export type RuntimeState = z.infer<typeof RuntimeStateSchema>;

export function emptyRuntimeState(): RuntimeState {
  return { version: 1, revealed: [], answers: {}, submitted: [], parameters: {} };
}
