import { LINE_HEIGHT_RATIO, TYPE_SCALE } from "./design-tokens";

/** 确定性文本测量：按舞台字体实测的字宽表；engine 与 figures 共用，不依赖 DOM / 字体。 */

export interface TextMetrics {
  width: number;
  height: number;
}

export interface TextMeasureOptions {
  fontSize?: number;
  lineHeight?: number;
}

/** label 默认字号；从 TYPE_SCALE 派生，避免两套字号。 */
export const DEFAULT_LABEL_FONT_SIZE = TYPE_SCALE.label;

/** Geist Mono 的 unicode-range；其余字符（中文、全角标点、弯引号等）由 Noto Sans SC 渲染。 */
const MONO_RANGES: ReadonlyArray<readonly [number, number]> = [
  [0x21, 0x7e], [0xa0, 0xac], [0xae, 0x113], [0x116, 0x12b], [0x12e, 0x131], [0x134, 0x137],
  [0x139, 0x13e], [0x141, 0x148], [0x14a, 0x14d], [0x150, 0x17e], [0x2212, 0x2212],
];

/** 按舞台字体在浏览器中实测的字宽（em）：等宽西文 0.6，空格 0.224，其余 1。 */
const MONO_EM = 0.6;
const SPACE_EM = 0.224;

function charWidth(ch: string, fontSize: number): number {
  const code = ch.codePointAt(0)!;
  if (code === 0x20) return SPACE_EM * fontSize;
  if (MONO_RANGES.some(([lo, hi]) => code >= lo && code <= hi)) return MONO_EM * fontSize;
  return fontSize;
}

export function measureText(text: string, options: TextMeasureOptions = {}): TextMetrics {
  const fontSize = options.fontSize ?? TYPE_SCALE.body;
  const lineHeight = options.lineHeight ?? Math.round(fontSize * LINE_HEIGHT_RATIO);
  const lines = text.split("\n");
  const maxWidth = Math.max(0, ...lines.map((line) => [...line].reduce((w, ch) => w + charWidth(ch, fontSize), 0)));
  return { width: Math.ceil(maxWidth), height: lines.length * lineHeight };
}
