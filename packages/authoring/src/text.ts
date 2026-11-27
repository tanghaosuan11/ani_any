/**
 * 旁白文本的确定性分句。
 *
 * 「一句一句显示」的呈现单元由这里切出（narration.sentences）。
 * 分句是确定性的（按句末标点 + 换行切），不引入 NLP 不确定性；
 * 接 TTS 后每个句子即一个朗读单元。
 */

const SENTENCE_BOUNDARY = /[。！？!?；;…\n]+/;

export function splitSentences(text: string): string[] {
  const normalized = text.replace(/\r\n/g, "\n");
  const sentences = normalized
    .split(SENTENCE_BOUNDARY)
    .map((s) => s.trim())
    .filter((s) => s.length > 0);
  if (sentences.length > 0) return sentences;
  const trimmed = text.trim();
  return trimmed ? [trimmed] : [];
}
