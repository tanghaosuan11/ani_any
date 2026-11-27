import type { TimelineEntry } from "@aniany/contracts";
import type { TermMorph } from "./term-layout";

/**
 * 公式逐项：同文本 term 从旧位置滑入，变化的 term 最后出现并高亮。
 * 只消费 compile 的 morph 计划，不读 latex。
 */

/** term 滑移（morph）时长；原地替换时旧节点渐隐也用它（与 term 滑入交叉淡出）。 */
export const MORPH_DURATION_MS = 400;
/** term 渐显时长（配合 morph 的交叉淡出）。 */
const TERM_FADE_MS = 300;
/** 相邻 term 的起步间隔：很小，整行几乎同时动，避免出现残缺的中间画面。 */
const TERM_STAGGER_MS = 40;
/** 变化项在不变项滑到一半时开始淡入（与滑移重叠，不等全部到位）。 */
const CHANGED_TERM_DELAY_MS = MORPH_DURATION_MS / 2;

export function termEntries(opts: {
  sceneId: string;
  beatId: string;
  nodeId: string;
  morphs: readonly TermMorph[];
  at: number;
  /** 翻页时上一页正在淡出，不跨页飞行，新页只淡入。 */
  turnsPage: boolean;
  /** 高亮时长参照节点高度（与节点出现时长同一口径）。 */
  placedHeight: number | undefined;
}): TimelineEntry[] {
  const { sceneId, beatId, nodeId, morphs, turnsPage, placedHeight } = opts;
  const entries: TimelineEntry[] = [];
  const normal = morphs.filter((m) => !m.changed);
  const changed = morphs.filter((m) => m.changed);

  const emitTerm = (morph: TermMorph, at: number) => {
    const termNodeId = `${sceneId}:${nodeId}#${morph.id}`;
    // term 渐显（fade 渐显 + move 滑入 = 交叉淡入）。
    entries.push({ kind: "show", sceneId, beatId, nodeId: termNodeId, at, duration: 180, fade: TERM_FADE_MS });
    // morph：不变 term 从上一公式里的同文本 term 位置滑入（位移由 compile 的 morphPlan 给出）。
    if (morph.fromRelX !== undefined && !turnsPage) {
      entries.push({
        kind: "move",
        sceneId,
        beatId,
        nodeId: termNodeId,
        from: { x: morph.fromRelX, y: morph.fromRelY ?? 0 },
        to: { x: morph.toRelX, y: 0 },
        at,
        duration: MORPH_DURATION_MS,
        easing: "easeOut",
      });
    }
    if (morph.changed) {
      entries.push({ kind: "highlight", sceneId, beatId, nodeId: `${sceneId}:${nodeId}#${morph.id}`, style: "underline", at, duration: placedHeight !== undefined ? Math.max(placedHeight, 700) : 700 });
    }
  };

  const startT = opts.at + 60;
  let termT = startT;
  for (const morph of normal) {
    emitTerm(morph, termT);
    termT += TERM_STAGGER_MS;
  }
  let changedT = normal.length > 0 ? startT + CHANGED_TERM_DELAY_MS : startT;
  for (const morph of changed) {
    emitTerm(morph, changedT);
    changedT += TERM_STAGGER_MS;
  }
  return entries;
}
