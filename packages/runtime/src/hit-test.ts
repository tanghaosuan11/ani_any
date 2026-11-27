import { choicePayload, type HitArea } from "@aniany/contracts";
import type { PlaybackEngine } from "./engine";

/**
 * 命中测试（决定 1）：给定一个点，判定命中哪个交互的哪一部分。各渲染端共用，结果一致。
 *
 * 只认 compile 给出的命中区域（矩形 + 坐标空间），不按节点几何推算。规则：
 * - 展开中的交互，其目标在最上层，先判（点目标 = 收起）；
 * - 触发点只有当前可见时才能点（还没出现 / 已隐藏的入口不响应）；
 * - 后声明的交互叠在上面，先判；
 * - 没有命中区域的交互（旧 playable）不参与，由渲染端自己兜底。
 */

export interface InteractionHit {
  interactionId: string;
  role: "trigger" | "target" | "option";
  /** role = option 时，选中的选项 id。 */
  optionId?: string;
}

/** 看得见的阈值（与 visibleNodeIds 一致）。 */
const VISIBLE = 0.001;

/** point 为视口像素（屏幕坐标，原点在左上角）。 */
export function hitTest(engine: PlaybackEngine, point: { x: number; y: number }): InteractionHit | undefined {
  const interactions = engine.reveals.filter((interaction) => interaction.hitAreas);
  const choices = engine.choices;
  if (interactions.length === 0 && choices.length === 0) return undefined;
  const state = engine.state();
  const vp = engine.viewport;
  const cam = state.camera;
  // 世界坐标的区域：把屏幕点换回世界坐标（screen = (world - c) * zoom + viewport / 2 的逆变换）。
  const world = cam && vp ? { x: (point.x - vp.width / 2) / cam.zoom + cam.cx, y: (point.y - vp.height / 2) / cam.zoom + cam.cy } : point;
  const inside = (area: HitArea): boolean => {
    const p = area.space === "world" ? world : point;
    return p.x >= area.x && p.x <= area.x + area.width && p.y >= area.y && p.y <= area.y + area.height;
  };

  // 选择题选项在最上层：到作答点后可点，已提交后不再响应。
  for (const envelope of [...choices].reverse()) {
    const payload = choicePayload(envelope);
    if (!payload || state.submitted.includes(envelope.id) || state.time < payload.pauseAt) continue;
    for (const option of payload.options) {
      if (inside(option.hitArea)) return { interactionId: envelope.id, role: "option", optionId: option.id };
    }
  }

  const ordered = [...interactions].reverse();
  for (const interaction of ordered) {
    if (!state.revealed.includes(interaction.id)) continue;
    if (interaction.hitAreas!.targets.some(inside)) return { interactionId: interaction.id, role: "target" };
  }
  for (const interaction of ordered) {
    const visible = (state.effectiveOpacities.get(interaction.trigger) ?? 0) > VISIBLE;
    if (visible && inside(interaction.hitAreas!.trigger)) return { interactionId: interaction.id, role: "trigger" };
  }
  return undefined;
}
