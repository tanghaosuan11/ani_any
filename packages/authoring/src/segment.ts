import type { SourceSpan } from "@aniany/contracts";

/**
 * 原文切分（source 的确定性规范化，不调用模型）：题干整体 + 题干分句 + 选项。
 *
 * 选项识别：按顺序寻找 A、B、C… 标记（「A 」「A.」「A、」「A：」「（A）」等），标记前须是开头、空白或标点，
 * 避免把正文里的「A错误」当成选项；至少识别到 A、B 两项才认为有选项。
 */

const OPTION_LETTERS = "ABCDEFGH";
/** 句末标点（分句时保留在句尾）。 */
const SENTENCE_END = /[。！？!?；;]/;

type Origin = SourceSpan["origin"];

interface Marker {
  label: string;
  /** 标记起点（含左括号）。 */
  at: number;
  /** 选项正文起点（标记之后）。 */
  textStart: number;
}

/** 在 from 之后寻找选项标记 letter。 */
function findMarker(text: string, letter: string, from: number): Marker | undefined {
  const pattern = new RegExp(`(^|[\\s。，、；;：:？?！!）)])([（(]?)${letter}(?:[)）]|[.．、:：]|\\s)`, "g");
  pattern.lastIndex = from;
  const match = pattern.exec(text);
  if (!match) return undefined;
  const at = match.index + match[1]!.length;
  return { label: letter, at, textStart: match.index + match[0].length };
}

function trimmed(text: string, start: number, end: number): { start: number; end: number } {
  let s = start;
  let e = end;
  while (s < e && /\s/.test(text[s]!)) s++;
  while (e > s && /\s/.test(text[e - 1]!)) e--;
  return { start: s, end: e };
}

function span(text: string, id: string, kind: SourceSpan["kind"], start: number, end: number, origin: Origin, label?: string): SourceSpan | undefined {
  const r = trimmed(text, start, end);
  if (r.end <= r.start) return undefined;
  return { id, kind, ...(label ? { label } : {}), text: text.slice(r.start, r.end), origin, start: r.start, end: r.end };
}

/** 切分一段原文；prefix 用于区分多份来源（问题 / 识图文本块）的 id。 */
export function segmentSource(text: string, origin: Origin, prefix = ""): SourceSpan[] {
  const markers: Marker[] = [];
  let from = 0;
  for (const letter of OPTION_LETTERS) {
    const marker = findMarker(text, letter, from);
    if (!marker) break;
    markers.push(marker);
    from = marker.textStart;
  }
  const options = markers.length >= 2 ? markers : [];
  const stemEnd = options.length > 0 ? options[0]!.at : text.length;

  const spans: SourceSpan[] = [];
  const stem = span(text, `${prefix}stem`, "stem", 0, stemEnd, origin);
  if (stem) {
    spans.push(stem);
    let sentenceStart = stem.start;
    let index = 1;
    for (let i = stem.start; i < stem.end; i++) {
      if (SENTENCE_END.test(text[i]!) || i === stem.end - 1) {
        const sentence = span(text, `${prefix}stem-${index}`, "sentence", sentenceStart, i + 1, origin);
        if (sentence) {
          spans.push(sentence);
          index++;
        }
        sentenceStart = i + 1;
      }
    }
  }
  options.forEach((marker, i) => {
    const end = i + 1 < options.length ? options[i + 1]!.at : text.length;
    const option = span(text, `${prefix}opt-${marker.label}`, "option", marker.textStart, end, origin, marker.label);
    if (option) spans.push(option);
  });
  return spans;
}
