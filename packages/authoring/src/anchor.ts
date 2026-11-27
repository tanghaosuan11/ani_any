import type { Diagnostic, SourceSpan, SpanAnchor } from "@aniany/contracts";

/**
 * 引用 → 锚点（确定性，不调用模型）：LLM 只返回「片段 id + 引用原话」，这里换算成片段内的字符区间。
 *
 * 匹配逐级降级：指定片段内精确匹配 → 指定片段内规范化匹配（忽略空白、全半角标点视为相同）→
 * 全部片段中查找（选项 / 分句优先于整段题干）→ 原话找不到但片段有效时锚定整段（exact=false）。
 * 每次降级都给出诊断；找不到就返回 undefined，绝不编造位置（D4）。
 */

export interface QuoteRef {
  spanId?: string;
  quote?: string;
}

export interface AnchorResult {
  anchor?: SpanAnchor;
  diagnostics: Diagnostic[];
}

/** 全角 → 半角（标点与字母数字），用于规范化比较。 */
function toHalfWidth(ch: string): string {
  const code = ch.codePointAt(0)!;
  if (code >= 0xff01 && code <= 0xff5e) return String.fromCodePoint(code - 0xfee0);
  if (ch === "\u3000") return " ";
  if (ch === "“" || ch === "”") return '"';
  if (ch === "‘" || ch === "’") return "'";
  if (ch === "、") return ",";
  if (ch === "。") return ".";
  return ch;
}

/** 规范化：去空白、全半角统一；同时返回规范化串每个字符在原串中的下标。 */
function normalize(text: string): { value: string; index: number[] } {
  let value = "";
  const index: number[] = [];
  for (let i = 0; i < text.length; i++) {
    const ch = text[i]!;
    if (/\s/.test(ch)) continue;
    value += toHalfWidth(ch);
    index.push(i);
  }
  return { value, index };
}

/** 在片段文本里找原话：先精确，再规范化。 */
function findIn(text: string, quote: string): { start: number; end: number; how: "exact" | "normalized" } | undefined {
  const exact = text.indexOf(quote);
  if (exact >= 0) return { start: exact, end: exact + quote.length, how: "exact" };
  const t = normalize(text);
  const q = normalize(quote).value;
  if (!q) return undefined;
  const at = t.value.indexOf(q);
  if (at < 0) return undefined;
  return { start: t.index[at]!, end: t.index[at + q.length - 1]! + 1, how: "normalized" };
}

const KIND_ORDER: Record<SourceSpan["kind"], number> = { option: 0, sentence: 1, stem: 2 };

export function resolveQuote(spans: readonly SourceSpan[], ref: QuoteRef): AnchorResult {
  const diagnostics: Diagnostic[] = [];
  const target = ref.spanId ? spans.find((s) => s.id === ref.spanId) : undefined;
  if (ref.spanId && !target) {
    diagnostics.push({ code: "ANCHOR_UNKNOWN_SPAN", severity: "warning", message: `引用了不存在的原文片段 ${ref.spanId}`, targetRef: ref.spanId });
  }
  const quote = ref.quote?.trim();

  if (quote) {
    if (target) {
      const hit = findIn(target.text, quote);
      if (hit) {
        if (hit.how === "normalized") {
          diagnostics.push({ code: "ANCHOR_FUZZY", severity: "info", message: `引用「${quote}」与原文有空白 / 标点差异，按规范化匹配`, targetRef: target.id });
        }
        return { anchor: { spanId: target.id, start: hit.start, end: hit.end, exact: true }, diagnostics };
      }
    }
    const candidates = [...spans].sort((a, b) => KIND_ORDER[a.kind] - KIND_ORDER[b.kind]);
    for (const span of candidates) {
      if (span === target) continue;
      const hit = findIn(span.text, quote);
      if (hit) {
        diagnostics.push({
          code: "ANCHOR_SPAN_CORRECTED",
          severity: "info",
          message: `引用「${quote}」不在 ${ref.spanId ?? "（未指定）"} 中，改为 ${span.id}`,
          targetRef: span.id,
        });
        return { anchor: { spanId: span.id, start: hit.start, end: hit.end, exact: true }, diagnostics };
      }
    }
  }

  if (target) {
    if (quote) {
      diagnostics.push({ code: "ANCHOR_QUOTE_NOT_FOUND", severity: "warning", message: `原文中找不到引用「${quote}」，降级为整段 ${target.id}`, targetRef: target.id });
    }
    return { anchor: { spanId: target.id, start: 0, end: target.text.length, exact: !quote }, diagnostics };
  }
  diagnostics.push({ code: "ANCHOR_UNRESOLVED", severity: "warning", message: `无法定位引用「${quote ?? ""}」` });
  return { diagnostics };
}

const sameOrigin = (a: SourceSpan["origin"], b: SourceSpan["origin"]) =>
  a.kind === b.kind && a.readingRef === b.readingRef && a.blockIndex === b.blockIndex;

/**
 * 锚点换算到「块」（题干整段 / 选项，即非分句片段）：分句内的区间加上分句在题干里的偏移。
 * 题板等展示按块排版，标注只需认块；找不到包含它的块时原样返回。
 */
export function toBlockAnchor(spans: readonly SourceSpan[], anchor: SpanAnchor): SpanAnchor {
  const span = spans.find((s) => s.id === anchor.spanId);
  if (!span || span.kind !== "sentence") return anchor;
  const block = spans.find((s) => s.kind !== "sentence" && sameOrigin(s.origin, span.origin) && s.start <= span.start && span.end <= s.end);
  if (!block) return anchor;
  const offset = span.start - block.start;
  return { ...anchor, spanId: block.id, start: anchor.start + offset, end: anchor.end + offset };
}
