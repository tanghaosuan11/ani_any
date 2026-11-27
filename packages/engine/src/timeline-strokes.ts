import type { TimelineEntry } from "@aniany/contracts";

/**
 * timeline 的「描边」模块：描边出现（画出来）与强调（重描一遍）。只认节点 id 与描边总长。
 */

/** 描边出现：比出现稍晚起笔（视线先落到讲解），画完一笔的时长。 */
export const DRAW_DELAY_MS = 300;
export const DRAW_MS = 600;
/** 强调（重描）：多个节点依次重描的起笔间隔。 */
const EMPHASIS_STAGGER_MS = 400;

/** 描边出现：dashOffset 从描边总长补间到 0（首帧与出现同时，起笔前保持不可见）。 */
export function drawInEntry(sceneId: string, beatId: string, nodeId: string, at: number, length: number): TimelineEntry {
  return {
    kind: "tween",
    sceneId,
    beatId,
    nodeId: `${sceneId}:${nodeId}`,
    property: "dashOffset",
    keyframes: [
      { at, value: length },
      { at: at + DRAW_DELAY_MS, value: length },
      { at: at + DRAW_DELAY_MS + DRAW_MS, value: 0, easing: "easeOut" },
    ],
  };
}

/** 强调：这些节点从 start 起依次重描一次（dashOffset 再从总长补间到 0）；返回条目与最后一笔画完的时刻。 */
export function retraceEntries(
  sceneId: string,
  beatId: string,
  nodeIds: readonly string[],
  drawOn: Readonly<Record<string, number>>,
  start: number
): { entries: TimelineEntry[]; end: number | undefined } {
  let end: number | undefined;
  const entries = nodeIds.map((id, i): TimelineEntry => {
    const at = start + i * EMPHASIS_STAGGER_MS;
    end = at + DRAW_MS;
    return {
      kind: "tween",
      sceneId,
      beatId,
      nodeId: `${sceneId}:${id}`,
      property: "dashOffset",
      keyframes: [
        { at, value: drawOn[id]! },
        { at: at + DRAW_MS, value: 0, easing: "easeOut" },
      ],
    };
  });
  return { entries, end };
}
