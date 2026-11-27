import { LINE_HEIGHT_RATIO, TYPE_SCALE, measureText } from "@aniany/core";
import type { Node, Rect } from "@aniany/contracts";

/**
 * 确定性编译的内部模块：measure。
 *
 * 尺寸由测量能力计算，根节点不写 x/y/width/height。
 * 提供两种测量器：naive（固定字符宽）与 font-metrics（按字符宽表估算，更接近真实字体）。
 * TODO: fontSet / measurementEngine / profile 等测量引擎待替换。
 */

export interface Size {
  width: number;
  height: number;
  /** 横向对齐锚点（px，相对节点左边），如公式的等号位置；布局可据此对齐多行。 */
  alignX?: number;
  /** 可寻址子部件的位置框（相对节点左上角，未缩放）；供依附节点定位。 */
  parts?: Record<string, Rect[]>;
  /** 描边总长：节点可按描边动画出现。 */
  strokeLength?: number;
}

export interface MeasureOptions {
  /** 可用于换行的宽度（基准单位 px）；缺省不换行。 */
  maxWidth?: number;
  /** 依附目标的位置框（相对本节点左上角，已缩放）；只有依附节点会收到。 */
  targets?: Rect[];
  /** 布局指定的盒子尺寸（基准单位）；组件应恰好占满它。 */
  box?: { width: number; height: number };
}

export interface Measurer {
  readonly profile: string;
  measure(node: Node, options?: MeasureOptions): Size;
}

export const DEFAULT_CHAR_WIDTH = 10;
export const DEFAULT_LINE_HEIGHT = 22;

export function readText(node: Node): string | undefined {
  const props = node.props as Record<string, unknown>;
  const text = props.text ?? props.latex ?? props.label ?? props.content;
  return typeof text === "string" ? text : undefined;
}

export const naiveMeasurer: Measurer = {
  profile: "naive-text/1",
  measure(node: Node): Size {
    const text = readText(node);
    if (text === undefined) {
      return { width: 120, height: 44 };
    }
    const lines = text.split("\n");
    const maxLen = Math.max(1, ...lines.map((l) => l.length));
    return {
      width: Math.ceil(maxLen * DEFAULT_CHAR_WIDTH) + 24,
      height: lines.length * DEFAULT_LINE_HEIGHT + 8,
    };
  },
};

export interface FontMeasurerOptions {
  fontSize?: number;
  lineHeight?: number;
}

export function makeFontMeasurer(options: FontMeasurerOptions = {}): Measurer {
  const fontSize = options.fontSize ?? TYPE_SCALE.body;
  const lineHeight = options.lineHeight ?? Math.round(fontSize * LINE_HEIGHT_RATIO);

  return {
    profile: `font-metrics/2@${fontSize}px`,
    measure(node: Node): Size {
      const text = readText(node);
      if (text === undefined) {
        return { width: 120, height: 44 };
      }
      const metrics = measureText(text, { fontSize, lineHeight });
      return {
        width: metrics.width + 24,
        height: metrics.height + 8,
      };
    },
  };
}

/** 依据 measurerProfile 选择测量器（`font-metrics/2@22px` 可指定字号）。 */
export function selectMeasurer(profile: string): Measurer {
  if (profile.startsWith("font-metrics")) {
    const m = profile.match(/@(\d+)px/);
    return makeFontMeasurer({ fontSize: m ? Number(m[1]) : undefined });
  }
  return naiveMeasurer;
}
