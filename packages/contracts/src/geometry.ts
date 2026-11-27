import { z } from "zod";

/** 几何图事实：点 / 线段 / 多边形 / 圆 / 自由标注，坐标为 viewBox 的数学坐标（y 向上）。 */

export const GeometryPointSchema = z.object({ id: z.string().min(1), x: z.number(), y: z.number(), label: z.string().optional() });
export type GeometryPoint = z.infer<typeof GeometryPointSchema>;
export const GeometrySegmentSchema = z.object({
  id: z.string().optional(),
  from: z.string().min(1),
  to: z.string().min(1),
  label: z.string().optional(),
  dashed: z.boolean().optional(),
});
export const GeometryPolygonSchema = z.object({
  id: z.string().optional(),
  points: z.array(z.string().min(1)).min(3),
  fill: z.boolean().optional(),
});
export const GeometryCircleSchema = z.object({
  id: z.string().optional(),
  center: z.string().min(1),
  radius: z.number().positive(),
  label: z.string().optional(),
  dashed: z.boolean().optional(),
});
export const GeometryFreeLabelSchema = z.object({ id: z.string().optional(), text: z.string().min(1), x: z.number(), y: z.number() });

export const GeometryShapeSchema = z.object({
  viewBox: z.object({ width: z.number().positive(), height: z.number().positive() }).optional(),
  points: z.array(GeometryPointSchema).optional(),
  segments: z.array(GeometrySegmentSchema).optional(),
  polygons: z.array(GeometryPolygonSchema).optional(),
  circles: z.array(GeometryCircleSchema).optional(),
  labels: z.array(GeometryFreeLabelSchema).optional(),
});
export type GeometryShape = z.infer<typeof GeometryShapeSchema>;

export const GeometryFactSchema = GeometryShapeSchema.extend({ stepRef: z.string().min(1) });
export type GeometryFact = z.infer<typeof GeometryFactSchema>;

/** knowledge 抽取的几何事实：不带 stepRef，只给粗粒度挂载点；content-model 生成步骤后再绑定。 */
export const KnowledgeGeometrySchema = GeometryShapeSchema.extend({ attach: z.enum(["conclusion", "last"]).optional() });
export type KnowledgeGeometry = z.infer<typeof KnowledgeGeometrySchema>;
