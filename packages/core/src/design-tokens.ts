/**
 * 视觉设计基础令牌（确定性、无 DOM、无依赖）。
 *
 * engine（布局）与 renderer（渲染）共用，避免"魔法数字"散落在各处。
 * 纯数据 + 纯函数：不引入布局算法，也不依赖具体 solver。
 */

import { HIT_AREA_MIN } from "./design-rules";

/** 8pt 间距阶梯（逻辑像素）。 */
export const SPACING = { xs: 4, sm: 8, md: 16, lg: 24, xl: 32, xxl: 48 } as const;

/** 非颜色 token：间距 / 圆角 / 描边 / 符号 / 命中区。单值来源，避免 recipe 各写各的。 */
export const TOKEN_NUMBERS: Readonly<Record<string, number>> = {
  "ui.spacing.xs": SPACING.xs,
  "ui.spacing.sm": SPACING.sm,
  "ui.spacing.md": SPACING.md,
  "ui.spacing.lg": SPACING.lg,
  "ui.spacing.xl": SPACING.xl,
  "ui.spacing.xxl": SPACING.xxl,
  "ui.radius.sm": 6,
  "ui.radius.md": 10,
  "ui.radius.lg": 16,
  "ui.stroke.hair": 1.5,
  "ui.stroke.strong": 2.5,
  "symbol.stroke": 2.5,
  "symbol.minSize": 48,
  "interaction.hit.min": HIT_AREA_MIN,
};

/**
 * 模块化字号阶梯（逻辑像素）。renderer 的 theme 字号 token 引用它，布局的分区高度也据此推算。
 * 命名按"信息层级"，不按具体位置，便于统一替换整套视觉。
 */
export const TYPE_SCALE = {
  display: 48,
  title: 32,
  subtitle: 24,
  body: 28,
  label: 18,
  caption: 15,
} as const;

/**
 * 文本样式 token → 字号。编译测量与 Web 主题共用同一张表，保证「按多大测」与「按多大画」一致。
 */
export const TEXT_TOKEN_SIZE: Readonly<Record<string, number>> = {
  "text.body": TYPE_SCALE.body,
  "text.title": TYPE_SCALE.title,
  "text.subtitle": TYPE_SCALE.subtitle,
  "text.label": TYPE_SCALE.label,
  "text.small": TYPE_SCALE.caption,
  "text.display": TYPE_SCALE.display,
};

/**
 * 文字角色 → 样式（字号 token / 字重 / 颜色 token / 分隔线）。composition 只给节点选角色（props.textRole），
 * compile 在测量前按这张表展开成样式属性（节点上显式写的属性优先）；组件只处理样式属性。
 * 整套视觉层级集中在此，换主题换表。
 */
export interface TextRoleStyle {
  styleToken?: string;
  weight?: "bold" | "normal";
  colorToken?: string;
  divider?: boolean;
}

export const TEXT_ROLES: Readonly<Record<string, TextRoleStyle>> = {
  /** 幕标题：导航信息，比讲解内容低一级。 */
  "scene-heading": { styleToken: "text.subtitle", weight: "bold", colorToken: "accent.primary", divider: true },
  /** 关键结果的公式（导演标 salience=key）：强调色。 */
  "formula.key": { colorToken: "accent.primary" },
  /** 关键结果的正文：强调色 + 加粗。 */
  "body.key": { weight: "bold", colorToken: "accent.primary" },
};

/**
 * 公式 1em 的逻辑像素（与 TYPE_SCALE 同一基准画布）。约为正文的 1.1 倍：
 * 分式 / 根号 / 上下标让公式行天然比文字行高，字号再大一屏就写不下几行推导。
 * 由 body 派生：调整正文字号时公式跟着走，不会出现公式比正文小。
 */
export const MATH_EM = Math.round(TYPE_SCALE.body * 1.1);

/**
 * 字号基准画布：TYPE_SCALE / MATH_EM 都按这个尺寸定义。
 * 更大的画布（如 1080p）由布局按 `canvasScale` 等比放大，不另起一套字号。
 */
export const REFERENCE_CANVAS = { width: 800, height: 600 } as const;

/**
 * 讲解内容（原题、公式、正文、标题）相对屏幕比例的缺省值：所有版式共用，同一节课字号一致。
 * 属于设备配置（CompileSettings.contentRatio 可覆盖），如手机竖屏可另取一档。
 */
export const CONTENT_RATIO = 0.8;

/** 画布相对基准画布的缩放（取宽、高比例的较小者，保证两个方向都放得下）。 */
export function canvasScale(canvas: { width: number; height: number }): number {
  return Math.min(canvas.width / REFERENCE_CANVAS.width, canvas.height / REFERENCE_CANVAS.height);
}

/** 行高倍数（文本测量/排版共用）。 */
export const LINE_HEIGHT_RATIO = 1.4;

/** 编译测量 profile：与 TYPE_SCALE.body 保持一致；字宽表变化时升版本（参与编译指纹）。 */
export const FONT_METRICS_PROFILE = `font-metrics/2@${TYPE_SCALE.body}px`;

/**
 * 安全区（占画布比例）：四周留白，底部留出字幕带。
 * 布局把内容放进安全区；字幕固定在底部带内，二者不重叠。
 */
export const SAFE_AREA_RATIO = { top: 0.06, right: 0.06, bottom: 0.14, left: 0.06 } as const;

export interface Insets {
  top: number;
  right: number;
  bottom: number;
  left: number;
}

/** 按画布尺寸算安全区像素内边距。 */
export function safeAreaInsets(canvas: { width: number; height: number }): Insets {
  return {
    top: Math.round(canvas.height * SAFE_AREA_RATIO.top),
    right: Math.round(canvas.width * SAFE_AREA_RATIO.right),
    bottom: Math.round(canvas.height * SAFE_AREA_RATIO.bottom),
    left: Math.round(canvas.width * SAFE_AREA_RATIO.left),
  };
}

/**
 * 旧 token → 命名空间 token。迁移期两套名字并存，值必须相同；
 * 改名与调值分开提交，否则分不清基线变化是哪一步造成的。
 */
export const TOKEN_ALIASES: Readonly<Record<string, string>> = {
  "canvas.background": "ui.paper.base",
  "text.primary": "ui.ink.900",
  "text.secondary": "ui.ink.500",
  "line.strong": "ui.line.strong",
  "line.primary": "ui.line.soft",
  "fill.surface": "ui.paper.surface",
  "fill.soft": "ui.paper.soft",
  "accent.primary": "ui.accent.base",
  "accent.primarySoft": "ui.accent.tint",
  "accent.highlight": "ui.accent.highlight",
  "accent.highlightFill": "ui.accent.highlightTint",
  "accent.warn": "ui.status.warn",
  "accent.success": "ui.status.success",
  "accent.error": "ui.status.error",
  "accent.successSoft": "ui.status.successTint",
  "accent.errorSoft": "ui.status.errorTint",
  "narration.color": "ui.subtitle.color",
  "narration.background": "ui.subtitle.background",
  "narration.scrim": "ui.subtitle.scrim",
};

/**
 * 命名空间之间的别名（如 interaction.state.* 复用 ui.status.*）：
 * 只补缺，不复制值，避免两套色值漂移。
 */
export const TOKEN_NAMESPACED_ALIASES: Readonly<Record<string, string>> = {
  "interaction.state.idle": "ui.line.soft",
  "interaction.state.idleFill": "ui.paper.surface",
  "interaction.state.hover": "ui.accent.base",
  "interaction.state.hoverFill": "ui.accent.tint",
  "interaction.state.pressed": "ui.accent.base",
  "interaction.state.pressedFill": "ui.accent.tint",
  "interaction.state.correct": "ui.status.success",
  "interaction.state.correctFill": "ui.status.successTint",
  "interaction.state.wrong": "ui.status.error",
  "interaction.state.wrongFill": "ui.status.errorTint",
  "interaction.focus.ring": "ui.accent.base",
  "chart.axis.line": "ui.line.soft",
  "chart.axis.label": "ui.ink.700",
  "symbol.fill": "ui.paper.surface",
  "symbol.highlight": "ui.accent.highlightTint",
};

/** 按别名表补出新名字，只补缺，不覆盖已显式声明的值。 */
export function withTokenAliases(tokens: Readonly<Record<string, string>>): Record<string, string> {
  const out: Record<string, string> = { ...tokens };
  for (const [legacy, namespaced] of Object.entries(TOKEN_ALIASES)) {
    const value = tokens[legacy];
    if (value !== undefined && out[namespaced] === undefined) out[namespaced] = value;
  }
  for (const [alias, source] of Object.entries(TOKEN_NAMESPACED_ALIASES)) {
    const value = out[source];
    if (value !== undefined && out[alias] === undefined) out[alias] = value;
  }
  return out;
}
