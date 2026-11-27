import { z } from "zod";
import { FACT_PART_PREFIX } from "./component-recipe";
import { DiagnosticSchema } from "./diagnostic";

/**
 * 情景面板（scenario 阶段 → composition）。
 *
 * 一个面板讲清一个步骤（如一个选项）：画面里有什么（实体 / 关系 / 状态标签 / 勾叉）+ 分批出现的顺序。
 * 不含坐标、尺寸、时间、旁白：摆放由组件、何时出现由 composition 按旁白分句决定、旁白由 direction 负责。
 */

export const ScenarioToneSchema = z.enum(["neutral", "primary", "success", "warn", "error"]);
export type ScenarioTone = z.infer<typeof ScenarioToneSchema>;

export const ScenarioEntitySchema = z.object({
  id: z.string().min(1),
  kind: z.enum(["person", "institution", "document", "group"]),
  label: z.string(),
  tone: ScenarioToneSchema.optional(),
  /** 群体（如合议庭）的成员小人，颜色区分身份；只对 group 有效。 */
  members: z.array(ScenarioToneSchema).optional(),
});
export type ScenarioEntity = z.infer<typeof ScenarioEntitySchema>;

export const ScenarioTagSchema = z.object({
  id: z.string().min(1),
  entity: z.string(),
  text: z.string(),
  tone: ScenarioToneSchema.optional(),
});
export type ScenarioTag = z.infer<typeof ScenarioTagSchema>;

export const ScenarioRelationSchema = z.object({
  id: z.string().min(1),
  from: z.string(),
  to: z.string(),
  label: z.string().optional(),
  tone: ScenarioToneSchema.optional(),
  /** 被拦住：本来要去、但规则不允许。 */
  blocked: z.boolean().optional(),
});
export type ScenarioRelation = z.infer<typeof ScenarioRelationSchema>;

export const ScenarioMarkSchema = z.object({
  id: z.string().min(1),
  entity: z.string(),
  kind: z.enum(["cross", "tick"]),
});
export type ScenarioMark = z.infer<typeof ScenarioMarkSchema>;

/** 列：按情节阶段或角色分组，列内自上而下。 */
export const ScenarioColumnSchema = z.object({
  id: z.string().min(1),
  title: z.string().optional(),
  entities: z.array(z.string()),
});
export type ScenarioColumn = z.infer<typeof ScenarioColumnSchema>;

export const ScenarioVisualSchema = z.object({
  columns: z.array(ScenarioColumnSchema).min(1),
  entities: z.array(ScenarioEntitySchema).min(1),
  tags: z.array(ScenarioTagSchema).optional(),
  relations: z.array(ScenarioRelationSchema).optional(),
  marks: z.array(ScenarioMarkSchema).optional(),
});
export type ScenarioVisual = z.infer<typeof ScenarioVisualSchema>;

export const ScenarioPanelSchema = z.object({
  /** 讲解的是哪个内容步骤（ContentModel.steps[].id）。 */
  stepRef: z.string().min(1),
  visual: ScenarioVisualSchema,
  /** 分批出现顺序：每批是元素 id（实体 / 标签 / 关系 / 勾叉）；每个元素恰好出现一次，关系的两端先于关系。 */
  reveal: z.array(z.array(z.string())).min(1),
});
export type ScenarioPanel = z.infer<typeof ScenarioPanelSchema>;

export const ScenarioCanvasStepSchema = z.object({
  stepRef: z.string().min(1),
  /** 这一步新增的元素：实体 / 标签 / 关系 / 勾叉，按出现批次分组。 */
  reveal: z.array(z.array(z.string())).min(1),
});
export type ScenarioCanvasStep = z.infer<typeof ScenarioCanvasStepSchema>;

export const ScenarioCanvasSchema = z.object({
  id: z.string().min(1),
  /** 一张画布覆盖多个步骤；元素 id 在整张画布内稳定。 */
  steps: z.array(ScenarioCanvasStepSchema).min(1),
  visual: ScenarioVisualSchema,
});
export type ScenarioCanvas = z.infer<typeof ScenarioCanvasSchema>;

export const ScenarioBundleSchema = z.object({
  schemaVersion: z.literal("scenario-bundle/1"),
  id: z.string().min(1),
  panels: z.array(ScenarioPanelSchema),
  /** 跨步骤稳定画布；有 canvas 时 composition 优先用它，panels 保留兼容。 */
  canvases: z.array(ScenarioCanvasSchema).optional(),
  diagnostics: z.array(DiagnosticSchema).optional(),
});
export type ScenarioBundle = z.infer<typeof ScenarioBundleSchema>;

/* ---- ScenarioMaterial：Scene Staging 的物料合同 ---- */

export const ScenarioMaterialStatusSchema = z.enum(["neutral", "positive", "warning", "negative", "blocked"]);
export type ScenarioMaterialStatus = z.infer<typeof ScenarioMaterialStatusSchema>;

export const ScenarioMaterialGroupSchema = z.object({
  id: z.string().min(1),
  title: z.string().optional(),
  entityRefs: z.array(z.string().min(1)),
});
export type ScenarioMaterialGroup = z.infer<typeof ScenarioMaterialGroupSchema>;

export const ScenarioMaterialEntitySchema = z.object({
  id: z.string().min(1),
  kind: z.enum(["person", "institution", "document", "group"]),
  label: z.string(),
  status: ScenarioMaterialStatusSchema.optional(),
});
export type ScenarioMaterialEntity = z.infer<typeof ScenarioMaterialEntitySchema>;

export const ScenarioMaterialTagSchema = z.object({
  id: z.string().min(1),
  entity: z.string().min(1),
  text: z.string(),
  status: ScenarioMaterialStatusSchema.optional(),
});
export type ScenarioMaterialTag = z.infer<typeof ScenarioMaterialTagSchema>;

export const ScenarioMaterialRelationSchema = z.object({
  id: z.string().min(1),
  from: z.string().min(1),
  to: z.string().min(1),
  label: z.string().optional(),
  status: ScenarioMaterialStatusSchema.optional(),
  blocked: z.boolean().optional(),
});
export type ScenarioMaterialRelation = z.infer<typeof ScenarioMaterialRelationSchema>;

export const ScenarioMaterialVisualSchema = z.object({
  /** 语义分组，不是屏幕列。 */
  groups: z.array(ScenarioMaterialGroupSchema).min(1),
  entities: z.array(ScenarioMaterialEntitySchema).min(1),
  tags: z.array(ScenarioMaterialTagSchema).optional(),
  relations: z.array(ScenarioMaterialRelationSchema).optional(),
  marks: z.array(ScenarioMarkSchema).optional(),
});
export type ScenarioMaterialVisual = z.infer<typeof ScenarioMaterialVisualSchema>;

export const ScenarioMaterialPanelSchema = z.object({
  stepRef: z.string().min(1),
  beatRef: z.string().min(1).optional(),
  visual: ScenarioMaterialVisualSchema,
  /** 这一步新增的语义元素，不是画面批次。 */
  addedRefs: z.array(z.string().min(1)),
});
export type ScenarioMaterialPanel = z.infer<typeof ScenarioMaterialPanelSchema>;

export const ScenarioMaterialCanvasStepSchema = z.object({
  stepRef: z.string().min(1).optional(),
  beatRef: z.string().min(1).optional(),
  addedRefs: z.array(z.string().min(1)),
});
export type ScenarioMaterialCanvasStep = z.infer<typeof ScenarioMaterialCanvasStepSchema>;

export const ScenarioMaterialCanvasSchema = z.object({
  id: z.string().min(1),
  visual: ScenarioMaterialVisualSchema,
  steps: z.array(ScenarioMaterialCanvasStepSchema).min(1),
});
export type ScenarioMaterialCanvas = z.infer<typeof ScenarioMaterialCanvasSchema>;

export const ScenarioMaterialSchema = z.object({
  schemaVersion: z.literal("scenario-bundle/2"),
  id: z.string().min(1),
  panels: z.array(ScenarioMaterialPanelSchema),
  canvases: z.array(ScenarioMaterialCanvasSchema).optional(),
  diagnostics: z.array(DiagnosticSchema).optional(),
});
export type ScenarioMaterial = z.infer<typeof ScenarioMaterialSchema>;

/**
 * 情景图组件的子部件命名约定：组件按它暴露子部件，composition 按它寻址，二者不依赖对方的实现。
 * 列标题 c-<列>、实体 e-<id>、标签 t-<id>、关系 r-<id>、勾叉 m-<id>。
 */
export const SCENARIO_PART_PREFIX = { column: "c-", entity: FACT_PART_PREFIX.entity, tag: "t-", relation: FACT_PART_PREFIX.relation, mark: "m-" } as const;

/** 情景画面里元素 id → 子部件名（不存在时 undefined）。 */
export function scenarioPartOf(visual: ScenarioVisual, elementId: string): string | undefined {
  if (visual.entities.some((e) => e.id === elementId)) return `${SCENARIO_PART_PREFIX.entity}${elementId}`;
  if ((visual.tags ?? []).some((t) => t.id === elementId)) return `${SCENARIO_PART_PREFIX.tag}${elementId}`;
  if ((visual.relations ?? []).some((r) => r.id === elementId)) return `${SCENARIO_PART_PREFIX.relation}${elementId}`;
  if ((visual.marks ?? []).some((m) => m.id === elementId)) return `${SCENARIO_PART_PREFIX.mark}${elementId}`;
  return undefined;
}

/** 列标题子部件（有标题的列）；元素所在列由 columns 决定。 */
export function scenarioColumnPartOf(visual: ScenarioVisual, entityId: string): string | undefined {
  const column = visual.columns.find((c) => c.entities.includes(entityId));
  return column?.title ? `${SCENARIO_PART_PREFIX.column}${column.id}` : undefined;
}

export function scenarioPartNames(visual: ScenarioVisual): string[] {
  return [
    ...visual.columns.filter((c) => c.title).map((c) => `${SCENARIO_PART_PREFIX.column}${c.id}`),
    ...visual.entities.map((e) => `${SCENARIO_PART_PREFIX.entity}${e.id}`),
    ...(visual.tags ?? []).map((t) => `${SCENARIO_PART_PREFIX.tag}${t.id}`),
    ...(visual.relations ?? []).map((r) => `${SCENARIO_PART_PREFIX.relation}${r.id}`),
    ...(visual.marks ?? []).map((m) => `${SCENARIO_PART_PREFIX.mark}${m.id}`),
  ];
}
