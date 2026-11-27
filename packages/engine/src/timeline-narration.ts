import type { Scene, TimelineEntry } from "@aniany/contracts";

/**
 * timeline 的「旁白」模块：一拍的旁白分句 → 每句的时刻与时长（字幕与子部件变化共用这一份）。
 * TODO: 接 TTS 后 duration 取实际朗读时长。
 */

/** 每字时长（接近中文朗读节奏），单句最短时长。 */
const NARRATION_MS_PER_CHAR = 220;
export const MIN_SENTENCE_DURATION_MS = 600;

export interface SentenceSlot {
  at: number;
  duration: number;
  text: string;
}

/** 分句（向后兼容：sentences 缺失时退化为整段单句）→ 从 start 起依次排开的时间槽。 */
export function sentenceSlots(beat: Scene["beats"][number], start: number): SentenceSlot[] {
  const sentences = beat.narration.sentences?.filter((s) => s.length > 0);
  const texts = sentences && sentences.length > 0 ? sentences : [beat.narration.text || ""];
  let at = start;
  return texts.map((text) => {
    const duration = Math.max(MIN_SENTENCE_DURATION_MS, text.length * NARRATION_MS_PER_CHAR);
    const slot = { at, duration, text };
    at += duration;
    return slot;
  });
}

export function narrationEntries(
  sceneId: string,
  beatId: string,
  slots: readonly SentenceSlot[],
  subtitle?: boolean
): TimelineEntry[] {
  return slots.map((slot, sentenceIndex) => ({
    kind: "narration",
    sceneId,
    beatId,
    sentenceIndex,
    at: slot.at,
    duration: slot.duration,
    text: slot.text,
    ...(subtitle === false ? { subtitle: false } : {}),
  }));
}
