import { z } from "zod";
import { ConnectorSpecSchema, SymbolInstanceSchema } from "./diagram";

/**
 * 示意图图模型：parts 是符号实例，constraints 是关节 / 连杆 / 锚点，connectors 只渲染。
 * 只解平移，不改变旋转。
 */

export const DiagramPartSchema = SymbolInstanceSchema;
export type DiagramPart = z.infer<typeof DiagramPartSchema>;

export const GraphPinRefSchema = z.object({ part: z.string(), pin: z.string() });
export type GraphPinRef = z.infer<typeof GraphPinRefSchema>;

const ConstraintRenderSchema = z.object({
  route: z.enum(["straight", "orthogonal", "arc"]).optional(),
  style: z
    .object({
      stroke: z.string(),
      width: z.number().optional(),
      dash: z.array(z.number()).optional(),
    })
    .optional(),
  arrow: z.enum(["none", "end", "both"]).optional(),
});

export const DistanceConstraintSchema = z.object({
  id: z.string(),
  kind: z.literal("distance"),
  a: GraphPinRefSchema,
  b: GraphPinRefSchema,
  /** 连杆目标长度；缺省 = 初始姿态下两 pin 的距离（刚性）。 */
  length: z.number().positive().optional(),
  /** 给出时渲染成一根连杆（不影响求解）。 */
  render: ConstraintRenderSchema.optional(),
});
export type DistanceConstraint = z.infer<typeof DistanceConstraintSchema>;

export const CoincidentConstraintSchema = z.object({
  id: z.string(),
  kind: z.literal("coincident"),
  a: GraphPinRefSchema,
  b: GraphPinRefSchema,
});
export type CoincidentConstraint = z.infer<typeof CoincidentConstraintSchema>;

export const AnchorConstraintSchema = z.object({
  id: z.string(),
  kind: z.literal("anchor"),
  a: GraphPinRefSchema,
  /** 该 pin 固定到的世界坐标（示意图局部坐标）。 */
  at: z.object({ x: z.number(), y: z.number() }),
});
export type AnchorConstraint = z.infer<typeof AnchorConstraintSchema>;

export const GraphConstraintSchema = z.discriminatedUnion("kind", [
  DistanceConstraintSchema,
  CoincidentConstraintSchema,
  AnchorConstraintSchema,
]);
export type GraphConstraint = z.infer<typeof GraphConstraintSchema>;

export const DiagramGraphSchema = z.object({
  /** 局部设计坐标尺寸；缺省时由求解结果/符号包围盒推导（当前由调用方提供）。 */
  canvas: z.object({ width: z.number().positive(), height: z.number().positive() }).optional(),
  parts: z.array(DiagramPartSchema),
  constraints: z.array(GraphConstraintSchema),
  /** 只渲染、不参与求解的连线（如链条）。端点 ref = part id。 */
  connectors: z.array(ConnectorSpecSchema).optional().default([]),
});
export type DiagramGraph = z.input<typeof DiagramGraphSchema>;
