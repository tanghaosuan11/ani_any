import type { PlayableInteractionEnvelope } from "@aniany/contracts";
import type { PlaybackEngine } from "@aniany/runtime";

/** 交互面板的一行：状态文案已经算好，UI 只负责展示。 */
export interface InteractionRow {
  id: string;
  kind: string;
  /** 交互发生时刻：reveal 用 freezeAt，其余用 pauseAt。 */
  at?: number;
  /** reveal 的触发节点，可跳到节点表 / 画布。 */
  trigger?: string;
  state: string;
  tone?: "ok" | "err";
  payload: unknown;
}

function timeOf(envelope: PlayableInteractionEnvelope): number | undefined {
  const value = envelope.payload.pauseAt;
  return typeof value === "number" ? value : undefined;
}

function submitText(state: { submitted: boolean; correct?: boolean }): string {
  if (!state.submitted) return " · 未提交";
  if (state.correct === undefined) return " · 已提交";
  return state.correct ? " · 正确" : " · 错误";
}

function toneOf(state: { submitted: boolean; correct?: boolean }): "ok" | "err" | undefined {
  if (!state.submitted || state.correct === undefined) return undefined;
  return state.correct ? "ok" : "err";
}

export function interactionRows(engine: PlaybackEngine): InteractionRow[] {
  const revealed = new Set(engine.state().revealed);
  const rows: InteractionRow[] = engine.reveals.map((interaction) => ({
    id: interaction.id,
    kind: "reveal",
    at: interaction.freezeAt,
    trigger: interaction.trigger,
    state: revealed.has(interaction.id) ? "已展开" : "未展开",
    ...(revealed.has(interaction.id) ? { tone: "ok" as const } : {}),
    payload: interaction,
  }));

  for (const envelope of engine.choices) {
    const state = engine.choiceState(envelope.id);
    rows.push({
      id: envelope.id,
      kind: envelope.kind,
      at: timeOf(envelope),
      state: state ? `${state.selected.length} 项${submitText(state)}` : "未开始",
      ...(state ? { tone: toneOf(state) } : {}),
      payload: envelope.payload,
    });
  }

  for (const envelope of engine.fills) {
    const state = engine.fillState(envelope.id) ?? engine.fillBlanksState(envelope.id);
    const value = state
      ? "value" in state
        ? state.value
        : state.blanks.map((blank) => `${blank.id}=${blank.value}`).join("，")
      : "";
    rows.push({
      id: envelope.id,
      kind: envelope.kind,
      at: timeOf(envelope),
      state: state ? `${value || "空"}${submitText(state)}` : "未开始",
      ...(state ? { tone: toneOf(state) } : {}),
      payload: envelope.payload,
    });
  }

  for (const envelope of [...engine.matches, ...engine.drags]) {
    const state = engine.matchState(envelope.id) ?? engine.dragState(envelope.id);
    const unit = envelope.kind === "match" ? "对" : "个";
    rows.push({
      id: envelope.id,
      kind: envelope.kind,
      at: timeOf(envelope),
      state: state ? `${Object.keys(state.assignments).length} ${unit}${submitText(state)}` : "未开始",
      ...(state ? { tone: toneOf(state) } : {}),
      payload: envelope.payload,
    });
  }

  for (const envelope of engine.texts) {
    const state = engine.textState(envelope.id);
    rows.push({
      id: envelope.id,
      kind: envelope.kind,
      at: timeOf(envelope),
      state: state ? `${state.value || "空"}${submitText(state)}` : "未开始",
      ...(state ? { tone: toneOf(state) } : {}),
      payload: envelope.payload,
    });
  }

  for (const envelope of engine.sliders) {
    const { parameter, targetNodeId } = envelope.payload;
    const value = typeof parameter === "string" ? engine.parameter(parameter) : undefined;
    rows.push({
      id: envelope.id,
      kind: envelope.kind,
      ...(typeof targetNodeId === "string" ? { trigger: targetNodeId } : {}),
      state: typeof parameter === "string" && value !== undefined ? `${parameter} = ${value}` : "未开始",
      payload: envelope.payload,
    });
  }

  return rows;
}
