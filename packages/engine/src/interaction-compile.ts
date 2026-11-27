import {
  CHOICE_FEATURE,
  CHOICE_KIND,
  CHOICE_SCHEMA_VERSION,
  REVEAL_FEATURE,
  REVEAL_KIND,
  REVEAL_SCHEMA_VERSION,
  validateInteractionEnvelope,
  type Diagnostic,
  type HitArea,
  type KernelNode,
  type PlayableInteraction,
  type PlayableInteractionEnvelope,
  type SceneDocument,
} from "@aniany/contracts";
import type { PlacedNode } from "./layout";
import type { Measurer } from "./measure";
import type { FlatTimeline } from "./timeline";

/**
 * 场景级交互 → playable 交互信封。
 *
 * choice 的命中区域与暂停时刻只在这里算：layout 只给节点位置，题板部件的框由组件的 measure.parts
 * 给出（与依附标注同源），runtime 不按文字几何推算。选项缺失 / correct 悬空都作为编译错误。
 */

type SceneNode = SceneDocument["scenes"][number]["nodes"][number];

export interface ChoiceCompileInput {
  document: SceneDocument;
  measure: Measurer;
  placements: Map<string, PlacedNode>;
  wrapWidths: Map<string, number>;
  nodeWrapWidths: Map<string, number>;
  timeline: FlatTimeline;
  /** 各幕的浮层节点 id（layout 给出），用于暂停时隐藏浮层。 */
  overlays: Map<string, readonly string[]>;
}

/** compile 为 choice 选项生成的状态层：按运行时状态切换可见性。 */
export interface ChoiceStateLayer {
  sceneId: string;
  node: KernelNode;
}

export interface InteractionCompileResult {
  interactions: PlayableInteractionEnvelope[];
  diagnostics: Diagnostic[];
  layers: ChoiceStateLayer[];
}

/** v2 的 reveal 转成 v3 信封（只在同一份 playable 里已有 choice 时使用）。 */
export function revealEnvelope(interaction: PlayableInteraction): PlayableInteractionEnvelope {
  const { id, kind, ...payload } = interaction;
  return { id, kind, schemaVersion: REVEAL_SCHEMA_VERSION, feature: REVEAL_FEATURE, payload };
}

function union(rects: ReadonlyArray<{ x: number; y: number; width: number; height: number }>): HitArea | undefined {
  if (rects.length === 0) return undefined;
  const left = Math.min(...rects.map((rect) => rect.x));
  const top = Math.min(...rects.map((rect) => rect.y));
  const right = Math.max(...rects.map((rect) => rect.x + rect.width));
  const bottom = Math.max(...rects.map((rect) => rect.y + rect.height));
  return { x: left, y: top, width: right - left, height: bottom - top, space: "world" };
}

function optionArea(input: ChoiceCompileInput, sceneId: string, node: SceneNode, part: string): HitArea | undefined {
  const placed = input.placements.get(node.id);
  if (!placed) return undefined;
  const wrap = input.nodeWrapWidths.get(`${sceneId}:${node.id}`) ?? input.wrapWidths.get(sceneId);
  const size = input.measure.measure(node, wrap !== undefined ? { maxWidth: wrap } : undefined);
  const rects = size.parts?.[part];
  if (!rects || rects.length === 0) return undefined;
  const scale = placed.scale ?? 1;
  return union(
    rects.map((rect) => ({
      x: placed.x + rect.x * scale,
      y: placed.y + rect.y * scale,
      width: rect.width * scale,
      height: rect.height * scale,
    }))
  );
}

/** 暂停时刻仍会显示 / 正在淡出的浮层：hide 恰好等于 at 时也算可见（淡出尚未结束）。 */
export function overlayVisibleAt(entries: FlatTimeline["entries"], nodeId: string, at: number): boolean {
  let visible = false;
  for (const entry of entries) {
    if (!("nodeId" in entry) || entry.nodeId !== nodeId) continue;
    if (entry.kind === "show" && entry.at <= at) visible = true;
    if (entry.kind === "hide" && entry.at < at) visible = false;
  }
  return visible;
}

export function compileChoiceInteractions(input: ChoiceCompileInput): InteractionCompileResult {
  const interactions: PlayableInteractionEnvelope[] = [];
  const diagnostics: Diagnostic[] = [];
  const layers: ChoiceStateLayer[] = [];

  for (const scene of input.document.scenes) {
    const sceneSpan = input.timeline.sceneSpans.find((span) => span.sceneId === scene.id);
    for (const interaction of scene.interactions ?? []) {
      if (interaction.kind !== "choice") continue;
      const correct = new Set(interaction.correct);
      const optionAreas: Array<{ id: string; correct: boolean; hitArea: HitArea }> = [];
      let failed = false;
      for (const option of interaction.options) {
        const node = scene.nodes.find((candidate) => candidate.id === option.nodeId);
        if (!node) {
          diagnostics.push({
            code: "COMPILE_CHOICE_NODE",
            severity: "error",
            message: `选择题 ${interaction.id} 的选项 ${option.id} 找不到节点 ${option.nodeId}`,
            targetRef: interaction.id,
          });
          failed = true;
          continue;
        }
        const hitArea = optionArea(input, scene.id, node, option.part);
        if (!hitArea) {
          diagnostics.push({
            code: "COMPILE_CHOICE_PART",
            severity: "error",
            message: `选择题 ${interaction.id} 的选项 ${option.id} 找不到部件 ${option.nodeId}#${option.part}`,
            targetRef: interaction.id,
          });
          failed = true;
          continue;
        }
        optionAreas.push({ id: option.id, correct: correct.has(option.id), hitArea });
      }
      const optionIds = new Set(interaction.options.map((option) => option.id));
      for (const id of interaction.correct) {
        if (!optionIds.has(id)) {
          diagnostics.push({
            code: "COMPILE_CHOICE_CORRECT",
            severity: "error",
            message: `选择题 ${interaction.id} 的正确选项 ${id} 不在 options 里`,
            targetRef: interaction.id,
          });
          failed = true;
        }
      }
      if (failed) continue;

      const stateful = choiceOptionStates(scene.id, interaction.id, optionAreas);
      const options = stateful.options;
      layers.push(...stateful.layers);
      const host = scene.nodes.find((node) => node.id === interaction.options[0]!.nodeId);
      const beatId = interaction.pauseBeat ?? host?.beatId;
      const beat = beatId ? input.timeline.beatSpans.find((span) => span.sceneId === scene.id && span.beatId === beatId) : undefined;
      const pauseAt = beat?.end ?? sceneSpan?.end ?? input.timeline.duration;
      const hidden = (input.overlays.get(scene.id) ?? [])
        .filter((nodeId) => overlayVisibleAt(input.timeline.entries, `${scene.id}:${nodeId}`, pauseAt))
        .map((nodeId) => `${scene.id}:${nodeId}`);
      const envelope = {
        id: interaction.id,
        kind: CHOICE_KIND,
        schemaVersion: CHOICE_SCHEMA_VERSION,
        feature: CHOICE_FEATURE,
        payload: {
          options,
          correct: [...correct],
          multiple: interaction.multiple ?? correct.size > 1,
          pauseAt,
          ...(hidden.length > 0
            ? { hideWhenPaused: hidden, undimWhenPaused: [`scene:${scene.id}`, `${scene.id}:__underlay`] }
            : {}),
        },
      };
      const validated = validateInteractionEnvelope(envelope);
      if (!validated.ok) {
        diagnostics.push({ code: "COMPILE_CHOICE_INVALID", severity: "error", message: validated.error, targetRef: interaction.id });
        continue;
      }
      interactions.push(validated.interaction);
    }
  }

  return { interactions, diagnostics, layers };
}

/** 每个选项三份状态层（选中 / 正确 / 错误）；状态层只带外观，可见性由 runtime 决定。 */
function choiceOptionStates(
  sceneId: string,
  interactionId: string,
  options: ReadonlyArray<{ id: string; correct: boolean; hitArea: HitArea }>
): {
  options: Array<{ id: string; correct: boolean; hitArea: HitArea; states: { selected: string; correct: string; wrong: string } }>;
  layers: ChoiceStateLayer[];
} {
  const layers: ChoiceStateLayer[] = [];
  const mapped = options.map((option) => {
    const base = `${sceneId}:__choice:${interactionId}:${option.id}`;
    const states = { selected: `${base}:selected`, correct: `${base}:correct`, wrong: `${base}:wrong` };
    const definitions = [
      [states.selected, "interaction.state.hoverFill", "interaction.state.hover"],
      [states.correct, "interaction.state.correctFill", "interaction.state.correct"],
      [states.wrong, "interaction.state.wrongFill", "interaction.state.wrong"],
    ] as const;
    for (const [id, fill, stroke] of definitions) layers.push({ sceneId, node: stateLayerNode(id, option.hitArea, fill, stroke) });
    return { ...option, states };
  });
  return { options: mapped, layers };
}

function stateLayerNode(id: string, area: HitArea, fill: string, stroke: string): KernelNode {
  return {
    kind: "transform",
    matrix: { a: 1, b: 0, c: 0, d: 1, e: area.x, f: area.y },
    child: {
      kind: "leaf",
      id,
      shape: { kind: "rect", size: { width: area.width, height: area.height }, corner: 8 },
      paint: [
        { kind: "fill", token: fill },
        { kind: "stroke", token: stroke },
      ],
    },
  };
}

/** 把状态层挂到对应幕的顶层（内容之上）；状态层不参与布局与时间轴。 */
export function attachChoiceStateLayers(root: KernelNode, layers: readonly ChoiceStateLayer[]): KernelNode {
  if (layers.length === 0 || root.kind !== "group") return root;
  const byScene = new Map<string, KernelNode[]>();
  for (const layer of layers) {
    const nodes = byScene.get(layer.sceneId) ?? [];
    nodes.push(layer.node);
    byScene.set(layer.sceneId, nodes);
  }
  return {
    ...root,
    children: root.children.map((child) => {
      if (child.kind !== "group" || !child.id) return child;
      const sceneId = child.id.startsWith("scene:") ? child.id.slice("scene:".length) : undefined;
      const extra = sceneId ? byScene.get(sceneId) : undefined;
      return extra ? { ...child, children: [...child.children, ...extra] } : child;
    }),
  };
}
