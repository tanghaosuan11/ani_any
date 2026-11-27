import type { ComponentManifest } from "./component";
import type { Diagnostic } from "./diagnostic";
import type { KernelNode, Rect, TermBox } from "./shape-kernel";
import type { AnchorRef, Side } from "./anchor";
import type { AnySchema } from "./schema";

/**
 * 组件配方：语义组件（componentType + props）→ 内核子树。
 * sidecar（parts / references / anchors）只描述可寻址部件、引用与锚点，与画成什么形状无关。
 */

/** 公式排版结果：SVG 资产引用 + 可寻址子表达式的包围盒（供局部高亮/morph）。 */
export interface TypesetResult {
  assetRef: string;
  terms: TermBox[];
  /** 公式显示尺寸（px）。由排版能力给出，测量器直接消费，避免解析 SVG 文本格式。 */
  size?: { width: number; height: number };
  /** 第一个关系符（=、<、≤ 等）左边缘的横向位置（px，相对公式左边）；没有关系符时缺省。供推导按等号对齐。 */
  alignX?: number;
}

/** 组件测量结果：尺寸 + 可选的横向对齐锚点（px，相对组件左边）。 */
export interface MeasuredSize {
  width: number;
  height: number;
  alignX?: number;
  /**
   * 可寻址子部件的位置框（px，相对组件左上角）：子部件名 → 框列表（一段文字跨行时有多个框）。
   * 与展开结果同源计算，供标注贴合子部件；不提供子部件的组件缺省。
   */
  parts?: Record<string, Rect[]>;
  /**
   * 描边总长（px）：组件由描边路径构成、可以「画出来」时给出（虚线模式 [L, L]），
   * compile 据此用 dashOffset 从 L 补间到 0 做描边出现；不提供则按普通方式出现。
   */
  strokeLength?: number;
}

/** 测量上下文：compile 注入排版能力，让公式组件自带测量（尺寸直接由排版给出）。 */
export interface MeasureContext {
  typesetMath?: (latex: string) => TypesetResult;
  /** 可用于换行的宽度（基准单位 px，由布局按安全区与屏幕比例给出）；缺省表示不换行。 */
  maxWidth?: number;
  /** 依附目标的位置框（相对本节点左上角、已按宿主缩放）；只有依附其它节点子部件的组件会收到。 */
  targets?: Rect[];
  /** 布局指定的盒子尺寸（基准单位）：组件应恰好占满它、自行安排内部内容（如浮层卡片）；缺省按内容自然尺寸。 */
  box?: { width: number; height: number };
}

/** 展开上下文：把组件内部的局部引用转成全局语义 id（entity#part）。 */
export interface RecipeContext {
  entityId: string;
  ref(localId: string, part?: string): string;
  /**
   * 公式排版能力（compile 的 asset 阶段注入，可选）：latex → SVG 资产 + terms。
   * 结果确定性（同 latex 同资产），可缓存；未注入时组件用 assetRef 编码 latex 兜底。
   */
  typesetMath?: (latex: string) => TypesetResult;
  /** 与测量时相同的换行宽度：组件据此断出与测量一致的行；缺省表示不换行。 */
  maxWidth?: number;
  /** 与测量时相同的依附目标位置框（见 MeasureContext.targets）。 */
  targets?: Rect[];
  /** 与测量时相同的盒子尺寸（见 MeasureContext.box）。 */
  box?: { width: number; height: number };
}

/**
 * 可寻址子部件（`entity#part`），用于局部出现 / 隐藏 / 强调。
 * 可见性规则（编译与运行时实际执行的）：有出现指令的部件在出现前隐藏，没有任何指令的部件跟随宿主显示。
 * 声明顺序即阅读顺序：同一时刻一起出现的部件按声明顺序错开（组件按自己的版面给出，如从左到右）。
 */
export interface PartSpec {
  name: string;
  /**
   * 依赖的其它部件：这些部件都出现后本部件才出现（如「边」依赖两端的「概念」）。
   * 编译期按依赖自动补齐出现时刻，composition 不需要知道部件之间的结构关系。
   */
  dependsOn?: string[];
  /** 出场方式（缺省 fade）：draw = 描边画出（线条类）；pop = 从中心弹出（块状），需给 origin。 */
  enter?: "fade" | "draw" | "pop";
  /** pop 的缩放中心（组件局部坐标）。 */
  origin?: { x: number; y: number };
}

/**
 * 由事实组成的画面（关系图、情景图、示意图……）里，对应某个事实的部件名：只由「事实类别 + 事实 id」推出。
 * 组件按这个约定声明部件，composition 按这个约定引用部件，双方都不需要知道对方的内部结构。
 */
export const FACT_PART_PREFIX = { entity: "e-", relation: "r-" } as const;

export function factPartOf(kind: keyof typeof FACT_PART_PREFIX, factId: string): string {
  return `${FACT_PART_PREFIX[kind]}${factId}`;
}

/** 组件暴露的锚点（连线可连接的边）。 */
export interface AnchorSpec {
  side: Side;
}

export interface ComponentRecipe extends ComponentManifest {
  /**
   * props → 内核子树（root 是任意 KernelNode）。
   * 产出的节点 id 用 ctx.ref 解析成语义 id，供 timeline 引用（show/move/highlight）。
   */
  expand(props: unknown, ctx: RecipeContext): KernelNode;
  /** 可寻址子部件。 */
  parts?(props: unknown): PartSpec[];
  /** 组件 props 中对其他节点/槽位的引用（连线/标注的 from/to），用于引用校验。 */
  references?(props: unknown): AnchorRef[];
  /** 组件暴露的锚点（连线可连的边）。 */
  anchors?(props: unknown): AnchorSpec[];
  /** 组件级测量：给出尺寸则 compile 使用它，否则退回全局 Measurer（文本/公式）。 */
  measure?(props: unknown, ctx?: MeasureContext): MeasuredSize | undefined;
  /** 组件级不变量校验（结构/几何）；domain 不变量由 DomainPack 负责。 */
  validate?(props: unknown): Diagnostic[];
  /** TODO: AnimatablePropSpec 未定义，数值动画落地后再加。 */
}
