import {
  choicePayload,
  dragPayload,
  fillPayload,
  matchPayload,
  revealPayload,
  sliderPayload,
  textPayload,
  type SliderInteractionPayload,
  type AnyPlayableDocument,
  type CameraKeyframe,
  type ChoiceInteractionPayload,
  type Effect,
  type InteractionEffectBinding,
  type KernelNode,
  type MatchInteractionPayload,
  type PlayableInteraction,
  type PlayableInteractionEnvelope,
  type TweenKeyframe,
  type TweenValue,
} from "@aniany/contracts";
import { decodePlayable } from "./playable";
import { applyEasing, easeOutCubic } from "@aniany/core";

/** 某节点在时刻 t 的补间属性（translate 是相对基础布局的偏移量）。 */
export interface AnimatedNodeState {
  translate?: { x: number; y: number };
  rotate?: number;
  scale?: number;
  opacity?: number;
  dashOffset?: number;
  /** 描边画出的进度 0..1。 */
  draw?: number;
  /** morph 后的 path d（烘焙关键帧，按时间取当前帧）。 */
  pathD?: string;
  /** rotate/scale 中心（节点局部坐标）。 */
  pivot?: { x: number; y: number };
}

/**
 * 播放引擎（单一播放头 + 属性轨道）。
 *
 * 确定性：给定时间 t，可推导当前可见节点与旁白。
 * 视觉部分是一棵内核树（scene.root），timeline 的 show nodeId 引用内核节点的 id。
 * 支持暂停 / 跳转（seek）/ 操作。
 */
export interface PlaybackState {
  time: number;
  duration: number;
  visibleNodeIds: string[];
  /** 各节点「自身」不透明度（0-1）：只有 timeline 里 show/hide 过的节点才有条目；支持渐显/渐隐。 */
  opacities: Map<string, number>;
  /** 各节点「有效」不透明度（含父级继承，乘法传播）：可见性权威，供测试/非 DOM 后端。 */
  effectiveOpacities: Map<string, number>;
  /** 各节点当前补间属性（transform / dashOffset / morph）。 */
  animated: Map<string, AnimatedNodeState>;
  /** 当前高亮的节点 + 样式（fill/box/underline）+ 可选子部件。 */
  highlightedNodes: Array<{ nodeId: string; style: "fill" | "box" | "underline"; partId?: string }>;
  /** 当前移动中的节点 + 目标位置 + 进度（0-1）。 */
  movingNodes: Array<{
    nodeId: string;
    to: { x: number; y: number };
    from?: { x: number; y: number };
    progress: number;
    easing?: "linear" | "easeOut" | "easeInOut";
  }>;
  /** 当前相机（正交）；缺省 = 无相机（identity，1:1）。 */
  camera?: { cx: number; cy: number; zoom: number };
  narration?: string;
  /** 当前处于展开状态的界面交互 id。 */
  revealed: string[];
  /** 各选择题已选的选项 id。 */
  answers: Record<string, string[]>;
  /** 已提交 / 已跳过的选择题 id。 */
  submitted: string[];
  /** 是否停在作答点（tick 不再前进，seek 解除）。 */
  paused: boolean;
  /** 参数当前值（slider 控制；跳转不清空）。 */
  parameters: Record<string, number>;
  /** 配对题：interactionId → itemId → targetId。 */
  assignments: Record<string, Record<string, string>>;
  /** 交互状态层：compile 生成的节点 id → 本帧可见度（0/1）。 */
  stateLayers: Map<string, number>;
}

export class PlaybackEngine {
  readonly document: AnyPlayableDocument;
  private time = 0;
  private readonly nodeIndex: Map<string, KernelNode>;
  /** 处于展开状态的界面交互（手动状态，不属于时间轴；跳转时清空）。 */
  private readonly revealed = new Set<string>();
  /** 选择题作答（手动状态；跳转不清空，与 reveal 不同）。 */
  private readonly answers = new Map<string, string[]>();
  private readonly submitted = new Set<string>();
  private readonly parameters = new Map<string, number>();
  /** 多空填空：interactionId → blankId → 提交值。 */
  private readonly fillBlankAnswers = new Map<string, Map<string, string>>();
  /** 自由文字作答：interactionId → 文本。 */
  private readonly textAnswers = new Map<string, string>();
  private readonly assignments = new Map<string, Map<string, string>>();
  /** 效果写入的节点属性（show / hide / set / tween）；压过时间轴。 */
  private readonly effectOpacities = new Map<string, number>();
  private readonly effectPaths = new Map<string, string>();
  private readonly effectTweens = new Map<
    string,
    { target: string; property: "parameter" | "opacity"; from: number; to: number; startedAt: number; durationMs: number }
  >();
  private pausedAt: number | undefined;

  constructor(playable: string) {
    this.document = decodePlayable(playable);
    this.nodeIndex = collectNodes(this.document.scene.root);
    if (this.document.ui) collectNodes(this.document.ui.root, this.nodeIndex);
  }

  get duration(): number {
    return this.document.duration;
  }

  /** 当前播放头（ms）。逐帧读它比 state() 便宜（后者要重算所有节点）。 */
  get position(): number {
    return this.time;
  }

  /** 内核树根节点（供 renderer 递归渲染）。 */
  get scene(): KernelNode {
    return this.document.scene.root;
  }

  /** 输出视口；旧 playable 无此字段时返回 undefined（renderer 视作无相机）。 */
  get viewport() {
    return this.document.viewport;
  }

  /** 屏幕空间元素的缩放（compile 给出；旧 playable 缺省 1）。 */
  get uiScale(): number {
    return this.document.uiScale ?? 1;
  }

  /** 界面层内核树根节点（屏幕空间）；没有界面层时 undefined。 */
  get ui(): KernelNode | undefined {
    return this.document.ui?.root;
  }

  /** v2 reveal 或 v3 reveal 信封归一化后的展开交互；renderer / hit-test 只认这个形状。 */
  get reveals(): PlayableInteraction[] {
    if (this.document.schemaVersion === "playable/2") return this.document.interactions ?? [];
    return (this.document.interactions ?? []).flatMap((envelope) => {
      const payload = revealPayload(envelope);
      return payload ? [{ id: envelope.id, kind: "reveal" as const, ...payload }] : [];
    });
  }

  /** 兼容旧调用：v3 文档只返回 reveal（choice 走 choices）。 */
  get interactions(): PlayableInteraction[] {
    return this.reveals;
  }

  get choices(): PlayableInteractionEnvelope[] {
    return this.document.schemaVersion === "playable/3"
      ? (this.document.interactions ?? []).filter((envelope) => envelope.kind === "choice")
      : [];
  }

  get paused(): boolean {
    return this.pausedAt !== undefined;
  }

  get matches(): PlayableInteractionEnvelope[] {
    return this.document.schemaVersion === "playable/3"
      ? (this.document.interactions ?? []).filter((envelope) => envelope.kind === "match")
      : [];
  }

  get drags(): PlayableInteractionEnvelope[] {
    return this.document.schemaVersion === "playable/3"
      ? (this.document.interactions ?? []).filter((envelope) => envelope.kind === "drag")
      : [];
  }

  /** 配对 + 拖拽共用一张映射；renderer 按 kind 决定手势。 */
  get assignmentInteractions(): PlayableInteractionEnvelope[] {
    return [...this.matches, ...this.drags];
  }

  get fills(): PlayableInteractionEnvelope[] {
    return this.document.schemaVersion === "playable/3"
      ? (this.document.interactions ?? []).filter((envelope) => envelope.kind === "fill")
      : [];
  }

  get texts(): PlayableInteractionEnvelope[] {
    return this.document.schemaVersion === "playable/3"
      ? (this.document.interactions ?? []).filter((envelope) => envelope.kind === "text")
      : [];
  }

  get sliders(): PlayableInteractionEnvelope[] {
    return this.document.schemaVersion === "playable/3"
      ? (this.document.interactions ?? []).filter((envelope) => envelope.kind === "slider")
      : [];
  }

  /** 参数当前值：未手动改过时取 compile 给的初值。 */
  parameter(name: string): number | undefined {
    const payload = this.sliderFor(name);
    if (!payload) return undefined;
    return this.parameters.get(name) ?? payload.value;
  }

  /** 设置参数：按 step 量化并钳制在 [min, max]；返回最终值，未知参数返回 undefined。 */
  setParameter(name: string, value: number): number | undefined {
    const payload = this.sliderFor(name);
    if (!payload || !Number.isFinite(value)) return undefined;
    const snapped = payload.step ? Math.round(value / payload.step) * payload.step : value;
    const clamped = Math.max(payload.min, Math.min(payload.max, snapped));
    this.parameters.set(name, clamped);
    return clamped;
  }

  sliderValue(id: string): number | undefined {
    const envelope = this.sliders.find((candidate) => candidate.id === id);
    const payload = envelope ? sliderPayload(envelope) : undefined;
    return payload ? this.parameter(payload.parameter) : undefined;
  }

  private sliderFor(name: string): SliderInteractionPayload | undefined {
    for (const envelope of this.sliders) {
      const payload = sliderPayload(envelope);
      if (payload?.parameter === name) return payload;
    }
    return undefined;
  }

  get pauseAt(): number | undefined {
    return this.pausedAt;
  }

  /** 切换某个界面交互的展开状态，返回切换后是否展开。 */
  toggleInteraction(id: string): boolean {
    const interaction = this.interactions.find((candidate) => candidate.id === id);
    if (!interaction) return false;
    const opening = !this.revealed.has(id);
    if (opening) this.revealed.add(id);
    else this.revealed.delete(id);
    this.applyEffects(interaction.effects, opening ? "open" : "close");
    return opening;
  }

  /** 执行效果：show/hide 改写节点可见性，set/tween 改写参数 / 不透明度 / 路径。 */
  applyEffects(bindings: readonly InteractionEffectBinding[] | undefined, when: InteractionEffectBinding["when"]): void {
    if (!bindings) return;
    for (const binding of bindings) {
      if (binding.when !== when) continue;
      for (const effect of binding.effects) this.applyEffect(effect, this.time);
    }
  }

  private applyEffect(effect: Effect, at: number): void {
    if (effect.kind === "show" || effect.kind === "hide") {
      for (const id of effect.nodeIds) this.effectOpacities.set(id, effect.kind === "show" ? 1 : 0);
      return;
    }
    if (effect.kind === "set") {
      if (effect.property === "path") {
        if (typeof effect.value === "string") this.effectPaths.set(effect.target, effect.value);
      } else if (effect.property === "parameter") {
        if (typeof effect.value === "number") this.parameters.set(effect.target, effect.value);
      } else if (typeof effect.value === "number") {
        this.effectOpacities.set(effect.target, effect.value);
      }
      return;
    }
    if (effect.kind === "tween") {
      if (effect.property === "parameter") {
        this.effectTweens.set(`parameter:${effect.target}`, {
          target: effect.target,
          property: "parameter",
          from: this.parameters.get(effect.target) ?? 0,
          to: effect.to,
          startedAt: at,
          durationMs: effect.durationMs ?? 0,
        });
      } else {
        this.effectTweens.set(`opacity:${effect.target}`, {
          target: effect.target,
          property: "opacity",
          from: this.effectOpacities.get(effect.target) ?? 1,
          to: effect.to,
          startedAt: at,
          durationMs: effect.durationMs ?? 0,
        });
      }
    }
  }

  seek(time: number): void {
    this.time = Math.max(0, Math.min(time, this.document.duration));
    // 跳转 = 回到时间轴驱动的画面，手动展开一律关闭；已答保留，未答不补答。
    this.revealed.clear();
    this.pausedAt = undefined;
  }

  tick(deltaMs: number): void {
    if (this.pausedAt !== undefined) return;
    const target = Math.min(this.duration, this.time + deltaMs);
    const pause = this.nextPause(this.time, target);
    if (pause !== undefined) {
      this.time = pause;
      this.pausedAt = pause;
      return;
    }
    this.time = target;
  }

  private nextPause(from: number, to: number): number | undefined {
    const pauses: number[] = [];
    for (const envelope of this.choices) {
      if (this.submitted.has(envelope.id)) continue;
      const payload = choicePayload(envelope);
      if (payload && payload.pauseAt > from && payload.pauseAt <= to) pauses.push(payload.pauseAt);
    }
    for (const envelope of this.fills) {
      if (this.submitted.has(envelope.id)) continue;
      const payload = fillPayload(envelope);
      if (payload && payload.pauseAt > from && payload.pauseAt <= to) pauses.push(payload.pauseAt);
    }
    for (const envelope of this.texts) {
      if (this.submitted.has(envelope.id)) continue;
      const payload = textPayload(envelope);
      if (payload && payload.pauseAt > from && payload.pauseAt <= to) pauses.push(payload.pauseAt);
    }
    for (const envelope of this.assignmentInteractions) {
      if (this.submitted.has(envelope.id)) continue;
      const payload = envelope.kind === "drag" ? dragPayload(envelope) : matchPayload(envelope);
      if (payload && payload.pauseAt > from && payload.pauseAt <= to) pauses.push(payload.pauseAt);
    }
    return pauses.length > 0 ? Math.min(...pauses) : undefined;
  }

  /** 提交填空；返回是否判对。空答案 / 已提交 / 未知 interaction 返回 undefined。 */
  answerFill(id: string, value: string): boolean | undefined {
    const envelope = this.fills.find((candidate) => candidate.id === id);
    const payload = envelope ? fillPayload(envelope) : undefined;
    if (!payload || "blanks" in payload || this.submitted.has(id)) return undefined;
    const text = value.trim();
    if (text.length === 0) return undefined;
    const correct = fillAnswerCorrect(payload.input, payload.answers, payload.tolerance ?? 0, text);
    this.answers.set(id, [text]);
    this.submitted.add(id);
    this.pausedAt = undefined;
    return correct;
  }

  /** 提交多空填空；所有空都非空才接受。 */
  answerFillBlanks(id: string, values: Record<string, string>): boolean | undefined {
    const envelope = this.fills.find((candidate) => candidate.id === id);
    const payload = envelope ? fillPayload(envelope) : undefined;
    if (!payload || !("blanks" in payload) || this.submitted.has(id)) return undefined;
    const filled = new Map<string, string>();
    for (const blank of payload.blanks) {
      const value = (values[blank.id] ?? "").trim();
      if (value.length === 0) return undefined;
      filled.set(blank.id, value);
    }
    this.fillBlankAnswers.set(id, filled);
    this.submitted.add(id);
    this.pausedAt = undefined;
    return payload.blanks.every((blank) => fillAnswerCorrect(blank.input, blank.answers, blank.tolerance ?? 0, filled.get(blank.id)!));
  }

  /** 提交自由文字；空文本 / 低于 minLength / 超过 maxLength 返回 undefined。 */
  answerText(id: string, value: string): boolean | undefined {
    const envelope = this.texts.find((candidate) => candidate.id === id);
    const payload = envelope ? textPayload(envelope) : undefined;
    if (!payload || this.submitted.has(id)) return undefined;
    const text = value.trim();
    if (text.length === 0) return undefined;
    if (payload.minLength !== undefined && text.length < payload.minLength) return undefined;
    if (payload.maxLength !== undefined && text.length > payload.maxLength) return undefined;
    this.textAnswers.set(id, text);
    this.submitted.add(id);
    this.pausedAt = undefined;
    return true;
  }

  skipText(id: string): boolean {
    const envelope = this.texts.find((candidate) => candidate.id === id);
    if (!envelope || this.submitted.has(id)) return false;
    this.textAnswers.delete(id);
    this.submitted.add(id);
    this.pausedAt = undefined;
    return true;
  }

  textState(id: string): { value: string; submitted: boolean } | undefined {
    const envelope = this.texts.find((candidate) => candidate.id === id);
    if (!envelope) return undefined;
    return { value: this.textAnswers.get(id) ?? "", submitted: this.submitted.has(id) };
  }

  /** 给某个条目指定目标；返回是否接受。 */
  assignMatch(id: string, itemId: string, targetId: string): boolean {
    return this.assignAssignment(id, itemId, targetId);
  }

  assignDrag(id: string, itemId: string, targetId: string): boolean {
    return this.assignAssignment(id, itemId, targetId);
  }

  private assignAssignment(id: string, itemId: string, targetId: string): boolean {
    const assignment = this.assignmentOf(id);
    if (!assignment || this.submitted.has(id)) return false;
    if (!assignment.payload.items.some((item) => item.id === itemId)) return false;
    if (!assignment.payload.targets.some((target) => target.id === targetId)) return false;
    const mapping = this.assignments.get(id) ?? new Map<string, string>();
    mapping.set(itemId, targetId);
    this.assignments.set(id, mapping);
    return true;
  }

  clearMatch(id: string, itemId: string): boolean {
    return this.clearAssignment(id, itemId);
  }

  clearDrag(id: string, itemId: string): boolean {
    return this.clearAssignment(id, itemId);
  }

  private clearAssignment(id: string, itemId: string): boolean {
    if (this.submitted.has(id)) return false;
    return this.assignments.get(id)?.delete(itemId) ?? false;
  }

  /** 提交整张配对；未全部配对返回 undefined。 */
  submitMatch(id: string): boolean | undefined {
    return this.submitAssignment(id);
  }

  submitDrag(id: string): boolean | undefined {
    return this.submitAssignment(id);
  }

  private submitAssignment(id: string): boolean | undefined {
    const assignment = this.assignmentOf(id);
    if (!assignment || this.submitted.has(id)) return undefined;
    const mapping = this.assignments.get(id);
    if (!mapping || assignment.payload.items.some((item) => !mapping.has(item.id))) return undefined;
    this.submitted.add(id);
    this.pausedAt = undefined;
    return isMatchCorrect(assignment.payload, mapping);
  }

  /** 一次写入整张映射并提交（测试 / 脚本用）。 */
  answerMatch(id: string, mapping: Record<string, string>): boolean | undefined {
    return this.answerAssignment(id, mapping);
  }

  answerDrag(id: string, mapping: Record<string, string>): boolean | undefined {
    return this.answerAssignment(id, mapping);
  }

  private answerAssignment(id: string, mapping: Record<string, string>): boolean | undefined {
    const assignment = this.assignmentOf(id);
    if (!assignment || this.submitted.has(id)) return undefined;
    const allowedItems = new Set(assignment.payload.items.map((item) => item.id));
    const allowedTargets = new Set(assignment.payload.targets.map((target) => target.id));
    const next = new Map<string, string>();
    for (const [item, target] of Object.entries(mapping)) {
      if (allowedItems.has(item) && allowedTargets.has(target)) next.set(item, target);
    }
    if (assignment.payload.items.some((item) => !next.has(item.id))) return undefined;
    this.assignments.set(id, next);
    this.submitted.add(id);
    this.pausedAt = undefined;
    return isMatchCorrect(assignment.payload, next);
  }

  skipMatch(id: string): boolean {
    return this.skipAssignment(id);
  }

  skipDrag(id: string): boolean {
    return this.skipAssignment(id);
  }

  private skipAssignment(id: string): boolean {
    const assignment = this.assignmentOf(id);
    if (!assignment || this.submitted.has(id)) return false;
    this.assignments.set(id, new Map());
    this.submitted.add(id);
    this.pausedAt = undefined;
    return true;
  }

  matchState(id: string): { assignments: Record<string, string>; submitted: boolean; correct?: boolean } | undefined {
    return this.assignmentState(id);
  }

  dragState(id: string): { assignments: Record<string, string>; submitted: boolean; correct?: boolean } | undefined {
    return this.assignmentState(id);
  }

  private assignmentState(id: string): { assignments: Record<string, string>; submitted: boolean; correct?: boolean } | undefined {
    const assignment = this.assignmentOf(id);
    if (!assignment) return undefined;
    const mapping = this.assignments.get(id) ?? new Map<string, string>();
    const submitted = this.submitted.has(id);
    const correct = submitted && mapping.size > 0 ? isMatchCorrect(assignment.payload, mapping) : undefined;
    return {
      assignments: Object.fromEntries(mapping),
      submitted,
      ...(correct !== undefined ? { correct } : {}),
    };
  }

  private assignmentOf(id: string): { envelope: PlayableInteractionEnvelope; payload: MatchInteractionPayload } | undefined {
    for (const envelope of this.assignmentInteractions) {
      if (envelope.id !== id) continue;
      const payload = envelope.kind === "drag" ? dragPayload(envelope) : matchPayload(envelope);
      if (payload) return { envelope, payload };
    }
    return undefined;
  }

  skipFill(id: string): boolean {
    const envelope = this.fills.find((candidate) => candidate.id === id);
    if (!envelope || this.submitted.has(id)) return false;
    this.answers.set(id, []);
    this.fillBlankAnswers.delete(id);
    this.submitted.add(id);
    this.pausedAt = undefined;
    return true;
  }

  fillState(id: string): { value: string; submitted: boolean; correct?: boolean } | undefined {
    const envelope = this.fills.find((candidate) => candidate.id === id);
    const payload = envelope ? fillPayload(envelope) : undefined;
    if (!payload || "blanks" in payload) return undefined;
    const value = this.answers.get(id)?.[0] ?? "";
    const submitted = this.submitted.has(id);
    const correct =
      submitted && value.length > 0 ? fillAnswerCorrect(payload.input, payload.answers, payload.tolerance ?? 0, value) : undefined;
    return { value, submitted, ...(correct !== undefined ? { correct } : {}) };
  }

  /** 多空填空状态：每个空的提交值与对错；跳过时不给对错。 */
  fillBlanksState(
    id: string
  ): {
    values: Record<string, string>;
    blanks: Array<{ id: string; value: string; correct?: boolean }>;
    submitted: boolean;
    correct?: boolean;
    correctCount: number;
    total: number;
  } | undefined {
    const envelope = this.fills.find((candidate) => candidate.id === id);
    const payload = envelope ? fillPayload(envelope) : undefined;
    if (!payload || !("blanks" in payload)) return undefined;
    const values = Object.fromEntries(this.fillBlankAnswers.get(id) ?? []);
    const submitted = this.submitted.has(id);
    const answered = submitted && payload.blanks.every((blank) => (values[blank.id] ?? "").length > 0);
    const blanks = payload.blanks.map((blank) => {
      const value = values[blank.id] ?? "";
      const correct = answered ? fillAnswerCorrect(blank.input, blank.answers, blank.tolerance ?? 0, value) : undefined;
      return { id: blank.id, value, ...(correct !== undefined ? { correct } : {}) };
    });
    const correct = answered ? blanks.every((blank) => blank.correct === true) : undefined;
    const correctCount = blanks.filter((blank) => blank.correct === true).length;
    return { values, blanks, submitted, correctCount, total: blanks.length, ...(correct !== undefined ? { correct } : {}) };
  }

  /** 点选一个选项：多选切换，单选替换；返回选中的选项 id。已提交 / 未知选项返回 undefined。 */
  toggleChoice(id: string, optionId: string): string[] | undefined {
    const envelope = this.choices.find((candidate) => candidate.id === id);
    const payload = envelope ? choicePayload(envelope) : undefined;
    if (!payload || this.submitted.has(id)) return undefined;
    if (!payload.options.some((option) => option.id === optionId)) return undefined;
    const current = this.answers.get(id) ?? [];
    const next = payload.multiple
      ? current.includes(optionId)
        ? current.filter((selected) => selected !== optionId)
        : [...current, optionId]
      : [optionId];
    if (next.length === 0) this.answers.delete(id);
    else this.answers.set(id, next);
    this.applyEffects(payload.effects, "select");
    return [...next];
  }

  /** 提交当前选择；返回是否全对。没有选择 / 已提交返回 undefined。 */
  submitChoice(id: string): boolean | undefined {
    const envelope = this.choices.find((candidate) => candidate.id === id);
    const payload = envelope ? choicePayload(envelope) : undefined;
    if (!payload || this.submitted.has(id)) return undefined;
    const selected = this.answers.get(id) ?? [];
    if (selected.length === 0) return undefined;
    this.submitted.add(id);
    this.pausedAt = undefined;
    const correct = isChoiceCorrect(payload, selected);
    this.applyEffects(payload.effects, "submit");
    this.applyEffects(payload.effects, correct ? "correct" : "wrong");
    return correct;
  }

  /** 一次选择并提交（单选快捷入口）；返回是否全对。已提交或未知选项返回 false。 */
  answerChoice(id: string, optionIds: readonly string[]): boolean {
    const envelope = this.choices.find((candidate) => candidate.id === id);
    const payload = envelope ? choicePayload(envelope) : undefined;
    if (!payload || this.submitted.has(id)) return false;
    const allowed = new Set(payload.options.map((option) => option.id));
    const selected = [...new Set(optionIds)].filter((optionId) => allowed.has(optionId));
    if (selected.length === 0) return false;
    this.answers.set(id, selected);
    this.submitted.add(id);
    this.pausedAt = undefined;
    const correct = isChoiceCorrect(payload, selected);
    this.applyEffects(payload.effects, "submit");
    this.applyEffects(payload.effects, correct ? "correct" : "wrong");
    return correct;
  }

  skipChoice(id: string): boolean {
    const envelope = this.choices.find((candidate) => candidate.id === id);
    if (!envelope || this.submitted.has(id)) return false;
    this.answers.set(id, []);
    this.submitted.add(id);
    this.pausedAt = undefined;
    const payload = choicePayload(envelope);
    this.applyEffects(payload?.effects, "submit");
    return true;
  }

  choiceState(id: string): { selected: string[]; submitted: boolean; correct?: boolean } | undefined {
    const envelope = this.choices.find((candidate) => candidate.id === id);
    const payload = envelope ? choicePayload(envelope) : undefined;
    if (!payload) return undefined;
    const selected = this.answers.get(id) ?? [];
    const submitted = this.submitted.has(id);
    // 跳过 = 已提交但没有选择：不给对错，也不显示正确答案。
    const correct = submitted && selected.length > 0 ? isChoiceCorrect(payload, selected) : undefined;
    return { selected: [...selected], submitted, ...(correct !== undefined ? { correct } : {}) };
  }

  state(): PlaybackState {
    // 每个节点的「自身」不透明度：show 可渐显（fade），hide 可渐隐（fade）；缺省瞬现/瞬隐。
    const opacities = new Map<string, number>();
    const animated = new Map<string, AnimatedNodeState>();
    const highlighted: Array<{ nodeId: string; style: "fill" | "box" | "underline"; partId?: string }> = [];
    const moving: Array<{ nodeId: string; to: { x: number; y: number }; from?: { x: number; y: number }; progress: number }> = [];
    let narration: string | undefined;

    // 展开中的交互：目标子树按冻结时刻取样（看到它「最终形成」的样子），其余节点按当前时刻。
    const frozen = this.interactions.filter((i) => this.revealed.has(i.id));
    const timeOf = (nodeId: string): number => {
      for (const interaction of frozen) {
        if (interaction.targets.some((target) => nodeId === target || nodeId.startsWith(`${target}#`))) return interaction.freezeAt;
      }
      return this.time;
    };

    // 有 show 条目的节点：尚未到 show 时刻的必须显式隐藏，避免「继承父节点」导致提前可见。
    const shownIds = new Set<string>();
    for (const entry of this.document.timeline) if (entry.kind === "show") shownIds.add(entry.nodeId);

    for (const entry of this.document.timeline) {
      // 旁白跟随播放头；节点按各自的取样时刻（展开中的交互目标冻结）。
      const now = entry.kind === "narration" ? this.time : timeOf(entry.nodeId);
      if (entry.kind === "show" && entry.at <= now) {
        const raw = entry.fade && entry.fade > 0 ? Math.min(1, (now - entry.at) / entry.fade) : 1;
        opacities.set(entry.nodeId, raw >= 1 ? 1 : easeOutCubic(raw));
      }
      if (entry.kind === "hide" && entry.at <= now) {
        const p = entry.fade && entry.fade > 0 ? Math.max(0, 1 - (now - entry.at) / entry.fade) : 0;
        opacities.set(entry.nodeId, Math.min(opacities.get(entry.nodeId) ?? 1, p));
      }
      if (entry.kind === "highlight" && entry.at <= now && now < entry.at + entry.duration) {
        highlighted.push({ nodeId: entry.nodeId, style: entry.style, partId: entry.partId });
      }
      if (entry.kind === "move" && entry.at <= now && now < entry.at + entry.duration) {
        moving.push({
          nodeId: entry.nodeId,
          to: entry.to,
          from: entry.from,
          progress: (now - entry.at) / entry.duration,
          ...(entry.easing ? { easing: entry.easing } : {}),
        });
      }
      if (entry.kind === "tween") {
        const value = sampleKeyframes(entry.keyframes, now);
        if (value !== undefined) {
          const target = animated.get(entry.nodeId) ?? {};
          if (entry.property === "translate") {
            if (typeof value === "object") target.translate = value;
          } else if (entry.property === "rotate") {
            if (typeof value === "number") target.rotate = value;
          } else if (entry.property === "scale") {
            if (typeof value === "number") target.scale = value;
          } else if (entry.property === "opacity") {
            if (typeof value === "number") target.opacity = value;
          } else if (entry.property === "dashOffset") {
            if (typeof value === "number") target.dashOffset = value;
          } else if (entry.property === "draw") {
            if (typeof value === "number") target.draw = value;
          }
          if (entry.pivot) target.pivot = entry.pivot;
          animated.set(entry.nodeId, target);
        }
      }
      if (entry.kind === "morph") {
        const d = sampleMorph(entry.keyframes, now);
        if (d !== undefined) {
          const target = animated.get(entry.nodeId) ?? {};
          target.pathD = d;
          animated.set(entry.nodeId, target);
        }
      }
      if (entry.kind === "narration" && entry.at <= this.time && this.time < entry.at + entry.duration) {
        if (entry.subtitle !== false) narration = entry.text;
      }
    }

    // 展开中的交互：声明的节点变淡（取当前补间与变淡值中较小的，已变淡的不再叠加）。
    for (const interaction of frozen) {
      for (const id of interaction.dim?.nodeIds ?? []) {
        const target = animated.get(id) ?? {};
        target.opacity = Math.min(target.opacity ?? 1, interaction.dim!.opacity);
        animated.set(id, target);
      }
    }

    // 尚未到 show 时刻的节点显式置 0（不继承父）；完全没有 show 条目的部件才继承。
    for (const id of shownIds) if (!opacities.has(id)) opacities.set(id, 0);

    // 展开中的交互目标一律可见：只在点按时出现的节点（正常播放中隐藏）也能展开。
    for (const interaction of frozen) for (const target of interaction.targets) opacities.set(target, 1);

    // 交互状态层：compile 生成、runtime 只切可见性；renderer 不按对错特判。
    const stateLayers = choiceStateLayers(this.choices, (id) => this.choiceState(id));
    for (const [id, opacity] of stateLayers) opacities.set(id, opacity);

    // 效果：tween 按播放头求值；其余效果已在触发时写进状态。
    for (const tween of this.effectTweens.values()) {
      const progress = tween.durationMs > 0 ? Math.min(1, Math.max(0, (this.time - tween.startedAt) / tween.durationMs)) : 1;
      const value = tween.from + (tween.to - tween.from) * progress;
      if (tween.property === "parameter") this.parameters.set(tween.target, value);
      else this.effectOpacities.set(tween.target, value);
    }
    for (const [id, opacity] of this.effectOpacities) opacities.set(id, opacity);
    for (const [id, pathD] of this.effectPaths) {
      const target = animated.get(id) ?? {};
      target.pathD = pathD;
      animated.set(id, target);
    }

    // 有效不透明度：沿内核树把自身不透明度乘法继承给子节点（父隐藏则子隐藏）。
    const effectiveOpacities = computeEffectiveOpacities(this.document.scene.root, opacities);
    if (this.document.ui) for (const [id, o] of computeEffectiveOpacities(this.document.ui.root, opacities)) effectiveOpacities.set(id, o);
    const visibleNodeIds = [...effectiveOpacities].filter(([, o]) => o > 0.001).map(([id]) => id);
    // 参数值：效果 / 滑块写入的优先，未动过的滑块取合同默认值。
    const parameters = new Map(this.parameters);
    for (const envelope of this.sliders) {
      const payload = sliderPayload(envelope);
      if (payload && !parameters.has(payload.parameter)) parameters.set(payload.parameter, payload.value);
    }

    return {
      time: this.time,
      duration: this.document.duration,
      visibleNodeIds,
      opacities,
      effectiveOpacities,
      animated,
      highlightedNodes: highlighted,
      movingNodes: moving,
      camera: sampleCamera(this.document.camera, this.time),
      narration,
      revealed: [...this.revealed],
      answers: Object.fromEntries(this.answers),
      submitted: [...this.submitted],
      paused: this.pausedAt !== undefined,
      assignments: Object.fromEntries(
        [...this.assignments].map(([id, mapping]) => [id, Object.fromEntries(mapping)] as const)
      ),
      parameters: Object.fromEntries(parameters),
      stateLayers,
    };
  }

  nodeById(id: string): KernelNode | undefined {
    return this.nodeIndex.get(id);
  }

  /** 所有带 id 的内核节点（供调试 / studio 展示）。 */
  get nodes(): KernelNode[] {
    return [...this.nodeIndex.values()];
  }
}

function isMatchCorrect(payload: { items: Array<{ id: string }>; correct: Record<string, string> }, mapping: Map<string, string>): boolean {
  return payload.items.every((item) => mapping.get(item.id) === payload.correct[item.id]);
}

function fillAnswerCorrect(input: "number" | "text", answers: readonly string[], tolerance: number, value: string): boolean {
  return input === "number" ? numericMatch(value, answers, tolerance) : answers.some((answer) => answer.trim() === value);
}

function numericMatch(value: string, answers: readonly string[], tolerance: number): boolean {
  const input = Number(value);
  if (!Number.isFinite(input)) return false;
  return answers.some((answer) => {
    const expected = Number(answer);
    return Number.isFinite(expected) && Math.abs(input - expected) <= tolerance;
  });
}

/** 选项状态层可见性：未提交显示选中；提交后正确项显示 correct、选错的选项显示 wrong，跳过不反馈。 */
function choiceStateLayers(
  choices: readonly PlayableInteractionEnvelope[],
  stateOf: (id: string) => { selected: string[]; submitted: boolean; correct?: boolean } | undefined
): Map<string, number> {
  const layers = new Map<string, number>();
  for (const envelope of choices) {
    const payload = choicePayload(envelope);
    const state = stateOf(envelope.id);
    if (!payload || !state) continue;
    const selected = new Set(state.selected);
    for (const option of payload.options) {
      if (!option.states) continue;
      const layer = !state.submitted
        ? selected.has(option.id)
          ? "selected"
          : undefined
        : state.correct === undefined
          ? undefined
          : option.correct
            ? "correct"
            : selected.has(option.id)
              ? "wrong"
              : undefined;
      layers.set(option.states.selected, layer === "selected" ? 1 : 0);
      layers.set(option.states.correct, layer === "correct" ? 1 : 0);
      layers.set(option.states.wrong, layer === "wrong" ? 1 : 0);
    }
  }
  return layers;
}

function isChoiceCorrect(payload: ChoiceInteractionPayload, selected: readonly string[]): boolean {
  const correct = new Set(payload.correct);
  return selected.length === correct.size && selected.every((id) => correct.has(id));
}

/** 在关键帧之间采样：t 早于首帧 → undefined（不产生动画）；晚于末帧 → 保持末值。 */
function sampleKeyframes(keyframes: TweenKeyframe[], t: number): TweenValue | undefined {
  if (keyframes.length === 0) return undefined;
  const kfs = [...keyframes].sort((a, b) => a.at - b.at);
  const first = kfs[0]!;
  if (t < first.at) return undefined;
  if (kfs.length === 1) return first.value;

  let i = 0;
  while (i + 1 < kfs.length && kfs[i + 1]!.at <= t) i++;
  const prev = kfs[i]!;
  const next = kfs[i + 1];
  if (!next) return prev.value;

  const span = next.at - prev.at || 1;
  const s = applyEasing(Math.min(1, Math.max(0, (t - prev.at) / span)), next.easing);
  if (typeof prev.value === "number" && typeof next.value === "number") {
    return prev.value + (next.value - prev.value) * s;
  }
  if (typeof prev.value === "object" && typeof next.value === "object") {
    return {
      x: prev.value.x + (next.value.x - prev.value.x) * s,
      y: prev.value.y + (next.value.y - prev.value.y) * s,
    };
  }
  return next.value;
}

/** morph 关键帧按时间取当前帧（编译期烘焙，逐帧 d；运行时不插值形状）。 */
function sampleMorph(keyframes: Array<{ at: number; d: string }>, t: number): string | undefined {
  if (keyframes.length === 0) return undefined;
  const kfs = [...keyframes].sort((a, b) => a.at - b.at);
  if (t < kfs[0]!.at) return undefined;
  let d = kfs[0]!.d;
  for (const k of kfs) {
    if (k.at <= t) d = k.d;
    else break;
  }
  return d;
}

/** 在时间 t 处对相机关键帧采样（cx/cy 线性，zoom 对数空间，支持 cut 硬切）。 */
function sampleCamera(track: CameraKeyframe[] | undefined, t: number): { cx: number; cy: number; zoom: number } | undefined {
  if (!track || track.length === 0) return undefined;
  const first = track[0]!;
  if (track.length === 1 || t <= first.at) return { cx: first.cx, cy: first.cy, zoom: first.zoom };

  let i = 0;
  while (i < track.length && track[i]!.at <= t) i++;
  const prev = track[i - 1]!;
  const next = track[i];
  // 到末尾，或下一帧是场景边界硬切 → 保持上一帧。
  if (!next || next.cut) return { cx: prev.cx, cy: prev.cy, zoom: prev.zoom };

  const span = next.at - prev.at || 1;
  const s = applyEasing(Math.min(1, Math.max(0, (t - prev.at) / span)), next.easing);

  const z0 = prev.zoom > 0 ? Math.log(prev.zoom) : 0;
  const z1 = next.zoom > 0 ? Math.log(next.zoom) : 0;
  return {
    cx: prev.cx + (next.cx - prev.cx) * s,
    cy: prev.cy + (next.cy - prev.cy) * s,
    zoom: Math.exp(z0 + (z1 - z0) * s),
  };
}

function collectNodes(node: KernelNode, out = new Map<string, KernelNode>()): Map<string, KernelNode> {  if (node.kind === "leaf" || node.kind === "group") {
    if (node.id) out.set(node.id, node);
  }
  if (node.kind === "group") {
    for (const child of node.children) collectNodes(child, out);
  } else if (node.kind === "transform") {
    collectNodes(node.child, out);
  }
  return out;
}

/**
 * 有效不透明度：沿内核树把各节点「自身」不透明度乘法继承给子节点。
 * 没有自身 show/hide 的节点（公式 term、示意图部件、编组…）自动继承父节点：
 * 这是可见性的唯一权威；renderer 用自身值 + DOM opacity 继承得到等价结果。
 * 编组在内核里声明的静态 opacity 也乘进去（与时间轴的值相乘）。
 */
export function computeEffectiveOpacities(root: KernelNode, self: Map<string, number>): Map<string, number> {
  const out = new Map<string, number>();
  const walk = (node: KernelNode, parentEff: number): void => {
    const nodeId = node.kind === "transform" ? undefined : node.id;
    const own = (nodeId ? (self.get(nodeId) ?? 1) : 1) * (node.kind === "group" ? (node.opacity ?? 1) : 1);
    const eff = parentEff * own;
    if (nodeId) out.set(nodeId, eff);
    if (node.kind === "group") for (const child of node.children) walk(child, eff);
    else if (node.kind === "transform") walk(node.child, eff);
  };
  walk(root, 1);
  return out;
}
