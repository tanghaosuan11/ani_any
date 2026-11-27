/** 语音时长与字幕槽的对齐：两个播放端共用同一套倍速换算。 */

const MIN_RATE = 0.85;
const MAX_RATE = 1.25;

/** 语音实际时长 → 播放倍速，让它正好落进字幕槽；夹在 [0.85, 1.25] 避免明显变声。 */
export function narrationRate(actualMs: number, slotMs: number): number {
  if (!(actualMs > 0) || !(slotMs > 0)) return 1;
  return Math.min(MAX_RATE, Math.max(MIN_RATE, actualMs / slotMs));
}
