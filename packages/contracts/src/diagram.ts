import { z } from "zod";
import type { KernelNode, Rect, Vec2 } from "./shape-kernel";

/**
 * 示意图装配合同（diagram）：图是数据。
 *
 * 一个 diagram 节点 = 局部坐标系里的「符号实例 + 连线 + 标注」。
 * 符号库（SymbolLibrary）是数据；diagram 组件只负责把装配体展开成内核。
 *
 * 约定：
 * - 所有坐标都是局部设计坐标（不是屏幕坐标），由组件自带，layout 只摆放整个块。
 * - 连线端点用命名引脚（symbol.pin），不是坐标；路由在 expand 内完成。
 * - 动画可指向符号/连线/标注的内部 id（`nodeId#symbolId` / `nodeId#connectorId`）。
 */

export const SymbolInstanceSchema = z.object({
  id: z.string(),
  /** 符号库 id（SymbolDef.id）。 */
  ref: z.string(),
  at: z.object({ x: z.number(), y: z.number() }),
  /** 静态朝向（度，绕 pivot）。 */
  rotate: z.number().optional(),
  scale: z.number().optional(),
  /** 覆盖符号默认 pivot（局部坐标）。 */
  pivot: z.object({ x: z.number(), y: z.number() }).optional(),
  /** 参数化几何（如 arrow.length）。 */
  params: z.record(z.string(), z.unknown()).optional(),
});
export type SymbolInstance = z.infer<typeof SymbolInstanceSchema>;

/** 连线端点：符号上的命名引脚；shift 为相对引脚的偏移（符号局部坐标），同一引脚有多条线时用来错开出线口。 */
const ConnectorEndSchema = z.object({
  ref: z.string(),
  pin: z.string(),
  shift: z.object({ x: z.number(), y: z.number() }).optional(),
});

export const ConnectorSpecSchema = z.object({
  id: z.string(),
  from: ConnectorEndSchema,
  to: ConnectorEndSchema,
  /** curve：平滑曲线，两端沿引脚所在边的法线方向进出（经过 via 时在途经点处顺着走向）。 */
  route: z.enum(["straight", "orthogonal", "arc", "curve"]).optional(),
  /**
   * 途经点（局部坐标，不含两端引脚）：给出时连线依次经过这些点，orthogonal 画折线，其余画平滑曲线。
   * 通常由布局给出（如分层布局里跨层的长边），让连线从留好的通道穿过而不压住别的符号。
   */
  via: z.array(z.object({ x: z.number(), y: z.number() })).optional(),
  style: z
    .object({
      stroke: z.string(),
      width: z.number().optional(),
      dash: z.array(z.number()).optional(),
    })
    .optional(),
  arrow: z.enum(["none", "end", "both"]).optional(),
});
export type ConnectorSpec = z.infer<typeof ConnectorSpecSchema>;

export const DiagramLabelSchema = z.object({
  id: z.string(),
  at: z.object({ x: z.number(), y: z.number() }),
  text: z.string(),
  /** 标注属于某个符号内部（如概念框里的名称）：重叠校验不把它算作「压住该符号」。 */
  inside: z.string().optional(),
});
export type DiagramLabel = z.infer<typeof DiagramLabelSchema>;

export const DiagramSpecSchema = z.object({
  /** 局部设计坐标系尺寸（也是 measure 的尺寸）。 */
  canvas: z.object({ width: z.number().positive(), height: z.number().positive() }),
  symbols: z.array(SymbolInstanceSchema),
  connectors: z.array(ConnectorSpecSchema).optional().default([]),
  labels: z.array(DiagramLabelSchema).optional(),
  /**
   * 可寻址部件：每个部件由若干符号 / 连线 / 标注组成（members 填它们的 id），展开时包成一组；
   * 连线的箭头随连线进组。部件名与依赖按部件协议（factPartOf / PartSpec.dependsOn）由生成规格的一方给出。
   */
  parts: z
    .array(
      z.object({
        name: z.string(),
        members: z.array(z.string()),
        dependsOn: z.array(z.string()).optional(),
        enter: z.enum(["fade", "draw", "pop"]).optional(),
        origin: z.object({ x: z.number(), y: z.number() }).optional(),
      })
    )
    .optional(),
});
export type DiagramSpec = z.input<typeof DiagramSpecSchema>;

/**
 * 符号定义（数据）：本地坐标 → 内核子树；命名引脚供连线；pivot 供旋转。
 * draw 必须是纯函数（同参数同结果），保证编译确定性。
 */
export interface SymbolDef {
  id: string;
  bounds: Rect;
  pins: Record<string, Vec2>;
  pivot?: Vec2;
  draw(params?: Record<string, unknown>): KernelNode[];
}

export type SymbolLibrary = Record<string, SymbolDef>;
