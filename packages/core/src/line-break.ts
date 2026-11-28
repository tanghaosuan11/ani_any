import { measureText } from "./text-metrics";

/**
 * 确定性断行（纯函数，无 DOM）：编译期按实测字宽表把文字断成多行，测量与渲染用同一结果。
 *
 * 规则：
 * - 西文单词 / 数字整体不拆（过长时才逐字硬断）；
 * - 避头：句读、右括号、右引号等不出现在行首（粘到前一个单元）；
 * - 避尾：左括号、左引号等不出现在行尾（粘到后一个单元）；
 * - 孤字：末行只剩一个字时，从上一行末尾挪一个下来（只对中日韩文字，不拆西文词）；
 * - 行首、行尾的空白丢弃；`\n` 强制换行。
 */

/** 不能出现在行首的标点（避头）。 */
const NO_LINE_START = new Set([..."，。、；：！？）》」』】〕〉”’…—·%,.;:!?)]}"]);
/** 不能出现在行尾的标点（避尾）。 */
const NO_LINE_END = new Set([..."（《「『【〔〈“‘([{"]);

export interface BrokenLine {
  /** 该行文字（等于原文 [start, end) 的切片）。 */
  text: string;
  /** 在原文中的起止下标（UTF-16），end 不含。 */
  start: number;
  end: number;
  /** 该行测量宽度（px）。 */
  width: number;
}

export interface LineBreakOptions {
  fontSize: number;
  /** 可用宽度（px）；缺省或非正数时只按 `\n` 换行。 */
  maxWidth?: number;
  /** 数字与单位、复合单位（20 m/s、m/s²、50 m）作为整体，不在中间断行。 */
  keepUnits?: boolean;
}

interface Unit {
  text: string;
  start: number;
  space: boolean;
}

const NUMBER = /^[+-]?\d+(?:\.\d+)?$/;
const UNIT = /^(?:[A-Za-z%°Ωμ][A-Za-z0-9]*|[²³])$/;
const FORMULA_CHAR = /^[A-Za-z0-9²³|()]+$/;
/** 下标 / 上标：跟随前面的字母或数字，不能落到行首。 */
const SUB_SUP = /^[₀-₉⁰-⁹²³]+$/u;
const OPERATOR = new Set(["/", "·", "^", "×", "*"]);

/** 把数字 + 单位、复合单位与简单公式粘成不可拆单元（只在不给 keepUnits 时也不影响旧行为）。 */
function mergeUnits(raw: readonly Unit[]): Unit[] {
  const out: Unit[] = [];
  for (let i = 0; i < raw.length; i++) {
    const first = raw[i]!;
    if (first.space) {
      out.push(first);
      continue;
    }
    let text = first.text;
    let numeric = NUMBER.test(text);
    let j = i + 1;
    while (j < raw.length) {
      const next = raw[j]!;
      if (next.space) {
        const following = raw[j + 1];
        if (numeric && following && UNIT.test(following.text)) {
          text += ` ${following.text}`;
          numeric = false;
          j += 2;
          continue;
        }
        break;
      }
      if (OPERATOR.has(next.text) && j + 1 < raw.length && !raw[j + 1]!.space) {
        text += next.text + raw[j + 1]!.text;
        numeric = false;
        j += 2;
        continue;
      }
      if (text.includes("/") && FORMULA_CHAR.test(next.text)) {
        text += next.text;
        j += 1;
        continue;
      }
      if (/^[²³]$/.test(next.text)) {
        text += next.text;
        j += 1;
        continue;
      }
      if (numeric && UNIT.test(next.text)) {
        text += next.text;
        numeric = false;
        j += 1;
        continue;
      }
      break;
    }
    out.push({ text, start: first.start, space: false });
    i = j - 1;
  }
  return out;
}

/** 下标 / 上标粘到前一个字母或数字，避免 O₂ 被拆成 O + ₂。 */
function joinSubSup(raw: readonly Unit[]): Unit[] {
  const out: Unit[] = [];
  for (const unit of raw) {
    const prev = out[out.length - 1];
    if (prev && !prev.space && !unit.space && SUB_SUP.test(unit.text) && /[A-Za-z0-9]$/.test(prev.text)) {
      out[out.length - 1] = { text: prev.text + unit.text, start: prev.start, space: false };
      continue;
    }
    out.push(unit);
  }
  return out;
}

/** 切成不可拆单元：西文词 / 空白 / 单个字符，再按避头避尾规则粘合。 */
function units(text: string, offset: number, keepUnits = false): Unit[] {
  const raw: Unit[] = [];
  for (const match of text.matchAll(/[A-Za-z0-9]+(?:[.'\-][A-Za-z0-9]+)*|\s+|./gsu)) {
    raw.push({ text: match[0], start: offset + match.index!, space: /^\s+$/.test(match[0]) });
  }
  const merged = joinSubSup(keepUnits ? mergeUnits(raw) : raw);
  const out: Unit[] = [];
  let prefix: Unit | undefined;
  for (const unit of merged) {
    if (prefix && !unit.space) {
      out.push({ text: prefix.text + unit.text, start: prefix.start, space: false });
      prefix = undefined;
      continue;
    }
    if (prefix) {
      out.push(prefix);
      prefix = undefined;
    }
    const last = out[out.length - 1];
    if (NO_LINE_START.has(unit.text) && last && !last.space) {
      last.text += unit.text;
      continue;
    }
    if (NO_LINE_END.has(unit.text)) {
      prefix = { ...unit };
      continue;
    }
    out.push({ ...unit });
  }
  if (prefix) out.push(prefix);
  return out;
}

function lineOf(source: string, start: number, end: number, fontSize: number): BrokenLine {
  const text = source.slice(start, end);
  return { text, start, end, width: measureText(text, { fontSize }).width };
}

/**
 * 末行只剩一个字时从上一行末尾挪一个下来，避免「刑」这种单字一行。
 * 不动的三种情况：跨空白断点（挪下来会带进空格）、避头标点（不能行首）、西文（会拆词）。
 */
function fixOrphan(lines: BrokenLine[], first: number, source: string, fontSize: number, maxWidth: number): void {
  if (!Number.isFinite(maxWidth)) return;
  const last = lines[lines.length - 1];
  const prev = lines[lines.length - 2];
  if (!last || !prev || lines.length - 2 < first) return;
  if ([...last.text].length !== 1) return;
  if (prev.end !== last.start) return;
  const chars = [...prev.text];
  const tail = chars[chars.length - 1];
  if (!tail || chars.length < 2) return;
  if (NO_LINE_START.has(tail) || /\s/.test(tail)) return;
  if (!/[\u3400-\u9fff]/.test(tail) || !/[\u3400-\u9fff]/.test(last.text)) return;
  const moved = lineOf(source, last.start - tail.length, last.end, fontSize);
  if (moved.width > maxWidth) return;
  lines[lines.length - 2] = lineOf(source, prev.start, prev.end - tail.length, fontSize);
  lines[lines.length - 1] = moved;
}

export function breakLines(text: string, options: LineBreakOptions): BrokenLine[] {
  const { fontSize } = options;
  const maxWidth = options.maxWidth !== undefined && options.maxWidth > 0 ? options.maxWidth : Number.POSITIVE_INFINITY;
  const width = (s: string) => measureText(s, { fontSize }).width;
  const lines: BrokenLine[] = [];

  let paragraphStart = 0;
  for (const paragraph of text.split("\n")) {
    const firstOfParagraph = lines.length;
    let lineStart = -1;
    let lineEnd = -1;
    const flush = () => {
      if (lineStart >= 0 && lineEnd > lineStart) lines.push(lineOf(text, lineStart, lineEnd, fontSize));
      lineStart = -1;
      lineEnd = -1;
    };
    const fits = (end: number) => width(text.slice(lineStart, end)) <= maxWidth;
    const append = (start: number, end: number) => {
      if (lineStart < 0) lineStart = start;
      lineEnd = end;
    };

    for (const unit of units(paragraph, paragraphStart, options.keepUnits)) {
      const end = unit.start + unit.text.length;
      if (unit.space) {
        // 空白只在行中保留：行首丢弃；放不下就换行（行尾空白不计入）。
        if (lineStart >= 0 && !fits(end)) flush();
        continue;
      }
      if (lineStart >= 0 && fits(end)) {
        append(unit.start, end);
        continue;
      }
      flush();
      if (width(unit.text) <= maxWidth) {
        append(unit.start, end);
        continue;
      }
      // 单个单元比整行还宽（超长西文词）：逐字硬断。
      let offset = unit.start;
      for (const ch of unit.text) {
        if (lineStart >= 0 && !fits(offset + ch.length)) flush();
        append(lineStart < 0 ? offset : lineStart, offset + ch.length);
        offset += ch.length;
      }
    }
    flush();
    fixOrphan(lines, firstOfParagraph, text, fontSize, maxWidth);
    paragraphStart += paragraph.length + 1;
  }
  return lines;
}

/** 片段 [start, end) 在断行结果中的位置框（局部坐标：第 i 行 y = i × lineHeight）。跨行时返回多个框。 */
export function spanRects(
  lines: BrokenLine[],
  span: { start: number; end: number },
  options: { fontSize: number; lineHeight: number }
): Array<{ x: number; y: number; width: number; height: number }> {
  const width = (s: string) => measureText(s, { fontSize: options.fontSize }).width;
  const rects: Array<{ x: number; y: number; width: number; height: number }> = [];
  lines.forEach((line, index) => {
    const from = Math.max(span.start, line.start);
    const to = Math.min(span.end, line.end);
    if (from >= to) return;
    const x = width(line.text.slice(0, from - line.start));
    rects.push({ x, y: index * options.lineHeight, width: width(line.text.slice(from - line.start, to - line.start)), height: options.lineHeight });
  });
  return rects;
}
