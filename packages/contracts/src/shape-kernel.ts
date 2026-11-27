import { z } from "zod";

/** L0 形状内核：渲染层的封闭词汇表。几何 / 样式 / 布局分离；组合靠 group / clip / transform，不做布尔 CSG。 */

/* ---- 几何 ---- */

export const Vec2Schema = z.object({ x: z.number(), y: z.number() });
export type Vec2 = z.infer<typeof Vec2Schema>;

export const SizeSchema = z.object({ width: z.number(), height: z.number() });
export type Size = z.infer<typeof SizeSchema>;

export const RectSchema = z.object({ x: z.number(), y: z.number(), width: z.number(), height: z.number() });
export type Rect = z.infer<typeof RectSchema>;

/** 仿射矩阵（SVG `matrix(a b c d e f)` 的 6 个参数）。布局阶段产出，渲染端直接映射。 */
export const Mat3Schema = z.object({
  a: z.number(),
  b: z.number(),
  c: z.number(),
  d: z.number(),
  e: z.number(),
  f: z.number(),
});
export type Mat3 = z.infer<typeof Mat3Schema>;

/** SVG path 的 `d` 属性；一切复杂形状都收敛到这里。 */
export const PathDataSchema = z.string();
export type PathData = z.infer<typeof PathDataSchema>;

/* ---- 样式（token 化，不写色值） ---- */

export const FillSchema = z.object({ kind: z.literal("fill"), token: z.string() });
export const StrokeSchema = z.object({
  kind: z.literal("stroke"),
  token: z.string(),
  width: z.number().optional(),
  /** 虚线模式（SVG stroke-dasharray）。连线/边框的 solid/dashed 靠它表达。 */
  dash: z.array(z.number()).optional(),
});
export const GradientSchema = z.object({ kind: z.literal("gradient"), token: z.string() });
export const ShadowSchema = z.object({ kind: z.literal("shadow"), token: z.string() });

export const PaintSchema = z.discriminatedUnion("kind", [FillSchema, StrokeSchema, GradientSchema, ShadowSchema]);
export type Paint = z.infer<typeof PaintSchema>;

/* ---- 文本 ---- */

export const TextStyleSchema = z.object({
  /** 样式令牌（字体族/字重/行高来自 theme）；提供则忽略下面的内联覆盖。 */
  token: z.string().optional(),
  fontSize: z.number().optional(),
  weight: z.enum(["normal", "bold"]).optional(),
  /** 水平对齐（节点文字居中常用 center）。 */
  textAlign: z.enum(["left", "center", "right"]).optional(),
  /** 行高倍数（多行文字）。 */
  lineHeight: z.number().optional(),
  /** 标题分隔线（渲染层按文本宽度绘制，engine 不做视觉特判）。 */
  divider: z.boolean().optional(),
});
export type TextStyle = z.infer<typeof TextStyleSchema>;

export const TextRunSchema = z.object({ text: z.string(), style: TextStyleSchema.optional() });
export type TextRun = z.infer<typeof TextRunSchema>;

/* ---- 公式子项（可寻址，用于局部高亮 / morph） ---- */

/** 公式 SVG 里一个可寻址子表达式的包围盒（相对公式整体坐标）。text 是子表达式的文本，供变换元数据匹配。 */
export const TermBoxSchema = z.object({
  id: z.string(),
  text: z.string(),
  bbox: RectSchema,
  /** 该 term 的独立 SVG 资产（分 term 排版时用；未分 term 排版则缺省）。 */
  assetRef: z.string().optional(),
  /**
   * 该 term 的几何：SVG path 的 `d`，px 坐标、原点在 term 包围盒左上角（compile 的排版阶段压平）。
   * 有它时组件直接发 path 叶子，公式和示意图因此共用同一种图元，渲染端不必再进图片内部改色。
   * 压平不了（如公式里含 `<text>` 字形）时缺省，组件退回 assetRef 的 image 叶子。
   */
  d: z.string().optional(),
});
export type TermBox = z.infer<typeof TermBoxSchema>;

/* ---- 形状（只有几何） ---- */

export const ShapeSchema = z.discriminatedUnion("kind", [
  z.object({ kind: z.literal("rect"), size: SizeSchema, corner: z.number().optional() }),
  z.object({ kind: z.literal("ellipse"), size: SizeSchema }),
  z.object({ kind: z.literal("path"), d: PathDataSchema }),
  z.object({ kind: z.literal("text"), runs: z.array(TextRunSchema).min(1), style: TextStyleSchema.optional() }),
  /**
   * 资产：raster（截图/照片）或 vector（公式/矢量图，编译期生成后存 AssetStore）。
   * `terms` 只对 vector 有意义，供局部寻址（局部高亮 / morph）。
   * fit（contain/cover）不进内核：它由 L1 组件展开成 transform + clip。
   */
  z.object({ kind: z.literal("image"), assetRef: z.string(), terms: z.array(TermBoxSchema).optional() }),
]);
export type Shape = z.infer<typeof ShapeSchema>;

/* ---- 内核节点（三种：leaf / group / transform） ---- */

/** 显式递归类型（不经过 z.infer，避免 schema↔type 循环引用）。 */
export type KernelNode =
  | { kind: "leaf"; id?: string; shape: Shape; paint: Paint[] }
  | {
      kind: "group";
      id?: string;
      children: KernelNode[];
      /** 把整组裁剪到 region（教学动画的局部遮罩 / 逐步 reveal 全靠它）。 */
      clip?: Shape;
      opacity?: number;
    }
  | { kind: "transform"; matrix: Mat3; child: KernelNode };

export const KernelNodeSchema: z.ZodType<KernelNode> = z.lazy(() =>
  z.discriminatedUnion("kind", [
    z.object({ kind: z.literal("leaf"), id: z.string().optional(), shape: ShapeSchema, paint: z.array(PaintSchema) }),
    z.object({
      kind: z.literal("group"),
      id: z.string().optional(),
      children: z.array(KernelNodeSchema),
      clip: ShapeSchema.optional(),
      opacity: z.number().min(0).max(1).optional(),
    }),
    z.object({ kind: z.literal("transform"), matrix: Mat3Schema, child: KernelNodeSchema }),
  ])
);

/** 内核场景：一棵以 group 为根的树；playable 的视觉部分即此。 */
export const KernelSceneSchema = z.object({ root: KernelNodeSchema });
export type KernelScene = z.infer<typeof KernelSceneSchema>;
