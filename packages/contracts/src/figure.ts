import { z } from "zod";
import { DiagnosticSchema } from "./diagnostic";

/**
 * 分层 IR 的第一层：FigurePlan（LLM/作者面向的 DSL）与 FigureGraph（编译器面向的 IR）。
 *
 * 铁律：
 * - FigurePlan / FigureGraph 不包含最终坐标；坐标只出现在 LayoutResult。
 * - LLM 只产出 FigurePlan；FigureGraph 由确定性 normalize 产生。
 * - 样式只允许 theme token（字符串），不允许原始 CSS/颜色。
 */

export const FigureArchetypeSchema = z.enum(["schematic", "composition", "data", "timeline"]);
export type FigureArchetype = z.infer<typeof FigureArchetypeSchema>;

export const FigureStyleSchema = z.record(z.string(), z.string());
export type FigureStyle = z.infer<typeof FigureStyleSchema>;

export const FigureDirectionSchema = z.enum(["none", "forward", "both"]);
export type FigureDirection = z.infer<typeof FigureDirectionSchema>;

export const FigureRelationKindSchema = z.enum(["wire", "link", "flow", "relation", "constraint"]);
export type FigureRelationKind = z.infer<typeof FigureRelationKindSchema>;

/** 语义布局提示：只给模式/方向/列数，不给坐标。 */
export const FigureLayoutIntentSchema = z.object({
  mode: z.enum(["auto", "rail", "rank", "grid", "free"]).optional(),
  direction: z.enum(["horizontal", "vertical"]).optional(),
  columns: z.number().int().positive().optional(),
  gap: z.number().positive().optional(),
});
export type FigureLayoutIntent = z.infer<typeof FigureLayoutIntentSchema>;

/* ---- FigurePlan（LLM 输出） ---- */

export const FigureEntitySchema = z.object({
  id: z.string().min(1),
  /** 业务角色：battery / wheel / step / concept ... */
  role: z.string().min(1).optional(),
  /** 符号库 id（纯关系图可以没有符号）。 */
  symbol: z.string().min(1).optional(),
  label: z.string().optional(),
  data: z.record(z.string(), z.unknown()).optional(),
  style: FigureStyleSchema.optional(),
});
export type FigureEntity = z.infer<typeof FigureEntitySchema>;

export const FigurePortRefSchema = z.object({
  entity: z.string().min(1),
  port: z.string().min(1).optional(),
});
export type FigurePortRef = z.infer<typeof FigurePortRefSchema>;

export const FigureRelationSchema = z.object({
  id: z.string().min(1),
  from: FigurePortRefSchema,
  to: FigurePortRefSchema,
  kind: FigureRelationKindSchema,
  direction: FigureDirectionSchema.optional(),
  label: z.string().optional(),
  style: FigureStyleSchema.optional(),
});
export type FigureRelation = z.infer<typeof FigureRelationSchema>;

export const FigureAnnotationSchema = z.object({
  id: z.string().min(1),
  target: FigurePortRefSchema.optional(),
  text: z.string().min(1),
  placement: z.enum(["above", "below", "left", "right"]).optional(),
});
export type FigureAnnotation = z.infer<typeof FigureAnnotationSchema>;

export const FigureInteractionIntentSchema = z.object({
  id: z.string().min(1),
  target: z.string().min(1),
  trigger: z.enum(["click", "observe", "drag"]),
  effect: z.enum(["reveal", "hide", "highlight", "select", "seek"]),
  data: z.record(z.string(), z.unknown()).optional(),
});
export type FigureInteractionIntent = z.infer<typeof FigureInteractionIntentSchema>;

export const FigurePlanSchema = z.object({
  schemaVersion: z.literal("figure-plan/1"),
  domain: z.string().min(1),
  archetype: FigureArchetypeSchema,
  entities: z.array(FigureEntitySchema).min(1),
  relations: z.array(FigureRelationSchema).default([]),
  annotations: z.array(FigureAnnotationSchema).optional(),
  data: z.record(z.string(), z.unknown()).optional(),
  interactions: z.array(FigureInteractionIntentSchema).optional(),
  layout: FigureLayoutIntentSchema.optional(),
});
export type FigurePlan = z.infer<typeof FigurePlanSchema>;

/* ---- FigureGraph（编译器 IR） ---- */

export const FigureNodeSchema = z.object({
  id: z.string().min(1),
  /** 图节点种类：component / step / concept / body ... */
  kind: z.string().min(1),
  symbol: z.string().min(1).optional(),
  /** 端口名（具体坐标由符号库/布局提供）。 */
  ports: z.array(z.string().min(1)).optional(),
  data: z.record(z.string(), z.unknown()).optional(),
  style: FigureStyleSchema.optional(),
});
export type FigureNode = z.infer<typeof FigureNodeSchema>;

export const FigureNodePortRefSchema = z.object({
  node: z.string().min(1),
  port: z.string().min(1).optional(),
});
export type FigureNodePortRef = z.infer<typeof FigureNodePortRefSchema>;

export const FigureEdgeSchema = z.object({
  id: z.string().min(1),
  from: FigureNodePortRefSchema,
  to: FigureNodePortRefSchema,
  kind: FigureRelationKindSchema,
  direction: FigureDirectionSchema.optional(),
  label: z.string().optional(),
  style: FigureStyleSchema.optional(),
});
export type FigureEdge = z.infer<typeof FigureEdgeSchema>;

export const FigureGroupSchema = z.object({
  id: z.string().min(1),
  nodes: z.array(z.string().min(1)).min(1),
  label: z.string().optional(),
});
export type FigureGroup = z.infer<typeof FigureGroupSchema>;

/** 示意级约束（只含无坐标约束）。 */
// TODO: 示意级约束还没有 anchor 等布局提示。
export const FigureConstraintSchema = z.discriminatedUnion("kind", [
  z.object({
    id: z.string().min(1),
    kind: z.literal("distance"),
    a: FigureNodePortRefSchema,
    b: FigureNodePortRefSchema,
    length: z.number().positive().optional(),
  }),
  z.object({
    id: z.string().min(1),
    kind: z.literal("coincident"),
    a: FigureNodePortRefSchema,
    b: FigureNodePortRefSchema,
  }),
]);
export type FigureConstraint = z.infer<typeof FigureConstraintSchema>;

export const FigureGraphAnnotationSchema = z.object({
  id: z.string().min(1),
  target: FigureNodePortRefSchema.optional(),
  text: z.string().min(1),
  placement: z.enum(["above", "below", "left", "right"]).optional(),
});
export type FigureGraphAnnotation = z.infer<typeof FigureGraphAnnotationSchema>;

export const FigureLayoutHintsSchema = FigureLayoutIntentSchema;
export type FigureLayoutHints = z.infer<typeof FigureLayoutHintsSchema>;

export const FigureGraphSchema = z.object({
  schemaVersion: z.literal("figure-graph/1"),
  domain: z.string().min(1),
  archetype: FigureArchetypeSchema,
  nodes: z.array(FigureNodeSchema).min(1),
  edges: z.array(FigureEdgeSchema).default([]),
  groups: z.array(FigureGroupSchema).optional(),
  constraints: z.array(FigureConstraintSchema).optional(),
  annotations: z.array(FigureGraphAnnotationSchema).optional(),
  layoutHints: FigureLayoutHintsSchema.optional(),
});
export type FigureGraph = z.input<typeof FigureGraphSchema>;


/* ---- FigurePlanBundle（figure-plan 阶段产物） ---- */

export const FigurePlanEntrySchema = z.object({
  /** 可选：绑定到某个 beat；缺省表示整题共用一张图。 */
  beatId: z.string().min(1).optional(),
  /** 可选：这张图属于哪个画面能力（多学科族同课时区分，如 visual.diagram.circuit / mechanics）。 */
  capability: z.string().min(1).optional(),
  /** 可选：这张图来自哪个图领域（如 circuit / mechanics）；缺省用 bundle.domain。 */
  domain: z.string().min(1).optional(),
  plan: FigurePlanSchema,
});
export type FigurePlanEntry = z.infer<typeof FigurePlanEntrySchema>;

export const FigurePlanBundleSchema = z.object({
  schemaVersion: z.literal("figure-plan-bundle/1"),
  id: z.string().min(1),
  domain: z.string().min(1),
  plans: z.array(FigurePlanEntrySchema).default([]),
  diagnostics: z.array(DiagnosticSchema).optional(),
});
export type FigurePlanBundle = z.infer<typeof FigurePlanBundleSchema>;

/* ---- FigureMaterial：Scene Staging 的物料合同 ---- */

export const FigureMaterialEntitySchema = FigureEntitySchema.omit({ style: true });
export type FigureMaterialEntity = z.infer<typeof FigureMaterialEntitySchema>;

export const FigureMaterialRelationSchema = FigureRelationSchema.omit({ style: true });
export type FigureMaterialRelation = z.infer<typeof FigureMaterialRelationSchema>;

export const FigureMaterialAnnotationSchema = FigureAnnotationSchema.omit({ placement: true });
export type FigureMaterialAnnotation = z.infer<typeof FigureMaterialAnnotationSchema>;

export const FigureMaterialPlanSchema = z.object({
  entities: z.array(FigureMaterialEntitySchema).min(1),
  relations: z.array(FigureMaterialRelationSchema).default([]),
  annotations: z.array(FigureMaterialAnnotationSchema).optional(),
  data: z.record(z.string(), z.unknown()).optional(),
});
export type FigureMaterialPlan = z.infer<typeof FigureMaterialPlanSchema>;

export const FigureMaterialEntrySchema = z.object({
  /** 语义范围：这张图对应哪个 Step；缺省表示整题共用。 */
  stepRef: z.string().min(1).optional(),
  /** 语义范围：这张图对应哪个 Lesson Beat；优先于 stepRef。 */
  beatRef: z.string().min(1).optional(),
  domain: z.string().min(1).optional(),
  plan: FigureMaterialPlanSchema,
});
export type FigureMaterialEntry = z.infer<typeof FigureMaterialEntrySchema>;

export const FigureMaterialBundleSchema = z.object({
  schemaVersion: z.literal("figure-plan-bundle/2"),
  id: z.string().min(1),
  domain: z.string().min(1),
  plans: z.array(FigureMaterialEntrySchema).default([]),
  diagnostics: z.array(DiagnosticSchema).optional(),
});
export type FigureMaterialBundle = z.infer<typeof FigureMaterialBundleSchema>;

/* ---- figure-plan 阶段的装配类型（纯数据，不放实现） ---- */

export interface FigurePlanExample {
  question: string;
  plan: unknown;
}

/** 符号 id → 端口名；用于校验 relation 的 port。 */
export type FigurePortResolver = (symbol: string) => string[] | undefined;

/** 一个图领域任务：多学科族同课时，一个任务产出一张带 capability 的计划。 */
export interface FigurePlanTask {
  domain: string;
  capability?: string;
  examples?: FigurePlanExample[];
  portResolver?: FigurePortResolver;
  instructions?: string;
  maxRepairs?: number;
}
