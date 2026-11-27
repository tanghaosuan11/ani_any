import { z } from "zod";

/** 通用物体 / 卡片场景：只描述语义与分组，不写坐标、像素或学科语法。 */

export const OBJECT_PART_PREFIX = { item: "i-", relation: "r-" } as const;

export function objectPartOf(kind: keyof typeof OBJECT_PART_PREFIX, id: string): string {
  return `${OBJECT_PART_PREFIX[kind]}${id}`;
}

export const ObjectItemSchema = z.object({
  id: z.string().min(1),
  /** card = 带标题/说明的卡片；object = 更紧凑的物体块。 */
  kind: z.enum(["card", "object"]),
  label: z.string().min(1),
  /** 一句说明；优先来自事实，不回退到整段旁白。 */
  detail: z.string().min(1).optional(),
  value: z.string().min(1).optional(),
  tone: z.enum(["neutral", "primary", "success", "warn", "error"]).optional(),
});
export type ObjectItem = z.infer<typeof ObjectItemSchema>;

export const ObjectRelationSchema = z.object({
  id: z.string().min(1),
  from: z.string().min(1),
  to: z.string().min(1),
  label: z.string().min(1).optional(),
  kind: z.enum(["arrow", "line", "blocked"]).optional(),
});
export type ObjectRelation = z.infer<typeof ObjectRelationSchema>;

export const ObjectSceneSchema = z.object({
  schemaVersion: z.literal("object-scene/1"),
  id: z.string().min(1),
  /** 这一拍的作用域（BeatPlan.id）。 */
  beatRef: z.string().min(1),
  title: z.string().min(1).optional(),
  layout: z.enum(["row", "column"]),
  items: z.array(ObjectItemSchema).min(1),
  relations: z.array(ObjectRelationSchema).optional(),
});
export type ObjectScene = z.infer<typeof ObjectSceneSchema>;

/** 组件 props：去掉场景身份，只保留可画内容。 */
export const ObjectScenePropsSchema = ObjectSceneSchema.omit({ schemaVersion: true, id: true, beatRef: true });
export type ObjectSceneProps = z.infer<typeof ObjectScenePropsSchema>;
