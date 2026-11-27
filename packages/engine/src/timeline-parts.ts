import type { Scene, TimelineEntry } from "@aniany/contracts";
import type { SentenceSlot } from "./timeline-narration";

/**
 * timeline 的「子部件变化」模块：Beat.partChanges 按所在句的开始时刻出现，同一句内依次错开。
 */

/** 所在句开始后稍等再出现（视线先跟上旁白），同一句内依次错开，淡入 / 淡出时长。 */
const PART_DELAY_MS = 200;
const PART_STAGGER_MS = 450;
export const PART_FADE_MS = 300;
/** 分组出现时组与组的间隔：一组出现后留出看清它的时间，再出下一组。 */
const GROUP_GAP_MS = 1400;

/**
 * 子部件变化 → 条目；hostShowAt 给出本拍浮层的出现时刻：浮层里的子部件不早于浮层本身出现
 * （否则浮层一出现就一下子全冒出来）。返回条目与最后一个变化结束的时刻（不早于 start）。
 */
export function partChangeEntries(
  sceneId: string,
  beat: Scene["beats"][number],
  slots: readonly SentenceSlot[],
  hostShowAt: ReadonlyMap<string, number>,
  start: number
): { entries: TimelineEntry[]; end: number } {
  let end = start;
  const orderInSentence = new Map<number, number>();
  // 分组的部件：同一句里按组号排出先后（第几组），同组同时出现。
  const groupRank = new Map<number, number[]>();
  for (const change of beat.partChanges ?? []) {
    if (change.group === undefined) continue;
    const sentence = Math.min(change.sentence ?? 0, slots.length - 1);
    const groups = groupRank.get(sentence) ?? [];
    if (!groups.includes(change.group)) groupRank.set(sentence, [...groups, change.group].sort((a, b) => a - b));
  }
  const entries = (beat.partChanges ?? []).map((change): TimelineEntry => {
    const sentence = Math.min(change.sentence ?? 0, slots.length - 1);
    const host = hostShowAt.get(change.part.split("#")[0]!);
    const base = Math.max(slots[sentence]!.at + PART_DELAY_MS, host !== undefined ? host + PART_FADE_MS : 0);
    let at: number;
    if (change.group !== undefined) {
      at = base + groupRank.get(sentence)!.indexOf(change.group) * GROUP_GAP_MS;
    } else {
      const order = orderInSentence.get(sentence) ?? 0;
      orderInSentence.set(sentence, order + 1);
      at = base + order * PART_STAGGER_MS;
    }
    end = Math.max(end, at + PART_FADE_MS);
    const nodeId = `${sceneId}:${change.part}`;
    return change.action === "show"
      ? { kind: "show", sceneId, beatId: beat.id, nodeId, at, duration: PART_FADE_MS, fade: PART_FADE_MS }
      : { kind: "hide", sceneId, beatId: beat.id, nodeId, at, fade: PART_FADE_MS };
  });
  return { entries, end };
}
