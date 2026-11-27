import type { SourceSpan } from "@aniany/contracts";

/**
 * 文档段落切分：只在 text / markdown 输入上工作，不解析 PDF / 表格 / 图片。
 * 以空行为段；Markdown 标题留在正文里，同时给章节引用，正文段落沿用最近标题作为 label。
 */
export function segmentDocument(text: string, documentRef: string): SourceSpan[] {
  const spans: SourceSpan[] = [];
  const paragraphs = text.split(/\n\s*\n/);
  let cursor = 0;
  let chapterRef: string | undefined;
  let chapterTitle: string | undefined;
  let sectionRef: string | undefined;
  let sectionTitle: string | undefined;
  let headingIndex = 0;
  paragraphs.forEach((paragraph, index) => {
    const rawStart = text.indexOf(paragraph, cursor);
    cursor = rawStart + paragraph.length;
    const leading = paragraph.length - paragraph.trimStart().length;
    const trailing = paragraph.length - paragraph.trimEnd().length;
    const start = rawStart + leading;
    const end = rawStart + paragraph.length - trailing;
    const body = text.slice(start, end);
    if (body.length === 0) return;
    const id = `${documentRef}-p${index + 1}`;
    const heading = /^(#{1,6})\s+(.+)$/m.exec(body);
    let label: string | undefined;
    if (heading) {
      headingIndex++;
      const ref = `${documentRef}-h${headingIndex}`;
      label = heading[2]!.trim();
      if (heading[1]!.length === 1) {
        chapterRef = ref;
        chapterTitle = label;
        sectionRef = undefined;
        sectionTitle = undefined;
      } else {
        sectionRef = ref;
        sectionTitle = label;
      }
    } else {
      label = sectionTitle ?? chapterTitle;
    }
    spans.push({
      id,
      kind: "stem",
      ...(label ? { label } : {}),
      text: body,
      origin: {
        kind: "document",
        documentRef,
        blockRef: id,
        ...(chapterRef ? { chapterRef } : {}),
        ...(sectionRef ? { sectionRef } : {}),
      },
      start,
      end,
    });
  });
  return spans;
}
