import { flowCrossPart, flowEdgePart, flowNodePart, type DirectionPlan, type FlowChart, type FlowChartMode, type SceneDocument } from "@aniany/contracts";
import type { DocumentNode } from "./composition-content";

/**
 * 解题流程图模块：整题一张图 → 各幕节点 + 每拍长出哪些节点。
 * 只放在能排侧栏的幕（board / derivation）；每幕只含讲到为止的节点，新节点与入边突出。
 */

type ScenePlan = DirectionPlan["scenes"][number];
type PartChange = NonNullable<SceneDocument["scenes"][number]["beats"][number]["partChanges"]>[number];

export type FlowPlacement = "aside" | "main";

export interface FlowScene {
  node: DocumentNode;
  /** aside = 与题板 / 推导并排；main = flow 模板的主画面。 */
  placement: FlowPlacement;
  partChanges: Map<string, PartChange[]>;
  spotlight: Map<string, string[]>;
  /** 每拍新出现节点所属的步骤（覆盖追踪：步骤 → beat → 流程图）。 */
  revealedSteps: Map<string, string>;
}

export function flowNodeId(sceneId: string): string {
  return `flow-${sceneId}`;
}

/** 能排侧栏的版式模板（合同 layoutIntent.region=aside 的约定）。 */
export const ASIDE_TEMPLATES: ReadonlySet<string> = new Set(["board", "derivation"]);
/** flow 模板没有侧栏位置，流程图画在该幕主画面。 */
const MAIN_FLOW_TEMPLATES: ReadonlySet<string> = new Set(["flow"]);

function placementOf(template: string | undefined): FlowPlacement | undefined {
  if (template && ASIDE_TEMPLATES.has(template)) return "aside";
  if (template && MAIN_FLOW_TEMPLATES.has(template)) return "main";
  return undefined;
}

/** 各幕的版式模板（composition 按布局策略算出）。知识点一幕讲概念，不放流程图。 */
export function planFlowScenes(
  directionPlan: DirectionPlan,
  chart: FlowChart,
  componentType: string,
  templateOf: (scene: ScenePlan) => string | undefined,
  mode: FlowChartMode = "solve"
): Map<string, FlowScene> {
  const scenes = directionPlan.scenes;
  const placements = scenes.map((scene) => (scene.beats.some((beat) => beat.visual.reference) ? undefined : placementOf(templateOf(scene))));
  const eligible = placements.map((placement) => placement !== undefined);
  if (!eligible.some(Boolean)) return new Map();
  const beats = scenes.flatMap((scene, sceneIndex) => scene.beats.map((beat) => ({ sceneIndex, beat })));
  const firstBeat = new Map<string, number>();
  beats.forEach(({ beat }, i) => {
    if (!firstBeat.has(beat.contentStepRef)) firstBeat.set(beat.contentStepRef, i);
  });

  // 每个节点落在哪一拍（全课 beat 序号）：所属步骤的第一拍；不在用流程图的幕里就挪到之后第一个可用的拍（没有就之前最后一个）。
  const landing = (index: number): number => {
    for (let i = index; i < beats.length; i++) if (eligible[beats[i]!.sceneIndex]) return i;
    for (let i = index; i >= 0; i--) if (eligible[beats[i]!.sceneIndex]) return i;
    return -1;
  };
  // 节点顺序即出现顺序：不早于前一个节点（落在同一拍的按顺序分组出现）；所属步骤没有拍的跟着前一个节点。
  let previous = landing(0);
  const beatOfNode = new Map<string, number>();
  for (const node of chart.nodes) {
    const own = firstBeat.get(node.stepRef);
    const at = own === undefined ? previous : Math.max(previous, landing(own));
    beatOfNode.set(node.id, at);
    previous = at;
  }

  const landingScene = new Map(chart.nodes.map((node) => [node.id, beats[beatOfNode.get(node.id)!]!.sceneIndex] as const));
  const firstFlowScene = Math.min(...[...landingScene.values()]);
  const result = new Map<string, FlowScene>();
  const partIds = {
    node: (id: string) => flowNodePart(id),
    edge: (id: string) => flowEdgePart(id),
    cross: (id: string) => flowCrossPart(id),
  };

  scenes.forEach((scene, sceneIndex) => {
    if (sceneIndex < firstFlowScene || !eligible[sceneIndex]) return;
    const hasLanding = chart.nodes.some((node) => landingScene.get(node.id) === sceneIndex);
    const hasFocus = scene.beats.some((beat) => chart.nodes.some((node) => node.stepRef === beat.contentStepRef));
    if (!hasLanding && !hasFocus) return;
    const visibleStart = new Set(chart.nodes.filter((node) => landingScene.get(node.id)! < sceneIndex).map((node) => node.id));
    const allNodes = chart.nodes.map((node) => partIds.node(node.id));
    const allEdges = chart.edges.map((edge) => partIds.edge(edge.id));
    const allCrosses = chart.nodes.filter((node) => node.kind === "wrong").map((node) => partIds.cross(node.id));
    const visibleStartEdges = chart.edges
      .filter((edge) => visibleStart.has(edge.from) && visibleStart.has(edge.to))
      .map((edge) => partIds.edge(edge.id));
    const visibleStartCrosses = chart.nodes
      .filter((node) => node.kind === "wrong" && visibleStart.has(node.id))
      .map((node) => partIds.cross(node.id));
    const visibleStartParts = new Set([
      ...chart.nodes.filter((node) => visibleStart.has(node.id)).map((node) => partIds.node(node.id)),
      ...visibleStartEdges,
      ...visibleStartCrosses,
    ]);
    const hiddenParts = [...allNodes, ...allEdges, ...allCrosses].filter((part) => !visibleStartParts.has(part));
    const id = flowNodeId(scene.id);
    const partChanges = new Map<string, PartChange[]>();
    const spotlight = new Map<string, string[]>();
    const revealedSteps = new Map<string, string>();
    const placement = placements[sceneIndex]!;
    // 整题同一份 props：每幕只控制部件显隐，布局不随幕变化；侧栏用 compact 版式，主画面保留完整字号。
    const compact = placement === "aside";
    const snake = !compact && chart.nodes.filter((node) => node.kind !== "wrong").length >= 5 && !chart.nodes.some((node) => node.kind === "wrong");
    const props = { ...chart, compact, mode, ...(snake ? { orientation: "snake" } : {}) } as unknown as FlowChart;
    const firstBeatId = scene.beats[0]!.id;
    // 同一句内同时隐藏，避免逐个错开导致后续节点晚出现。
    const hideAll: PartChange[] = hiddenParts.map((part) => ({ part: `${id}#${part}`, action: "hide" as const, sentence: 0, group: 0 }));
    for (const beat of scene.beats) {
      const fresh = chart.nodes.filter((node) => beats[beatOfNode.get(node.id)!]!.beat.id === beat.id);
      const changes = beat.id === firstBeatId ? [...hideAll] : (partChanges.get(beat.id) ?? []);
      if (fresh.length > 0) {
        changes.push(...fresh.map((node, group) => ({ part: `${id}#${partIds.node(node.id)}`, action: "show" as const, sentence: 0, group })));
        revealedSteps.set(beat.id, fresh[0]!.stepRef);
      }
      // 同一内容的每一拍都突出对应节点，而不是只在节点首次出现的那一拍。
      const active = chart.nodes.filter((node) => node.stepRef === beat.contentStepRef);
      if (active.length > 0) {
        const activeIds = new Set(active.map((node) => node.id));
        spotlight.set(beat.id, [
          ...active.map((node) => `${id}#${partIds.node(node.id)}`),
          ...active.filter((node) => node.kind === "wrong").map((node) => `${id}#${partIds.cross(node.id)}`),
          ...chart.edges
            .filter((edge) => activeIds.has(edge.from) || activeIds.has(edge.to))
            .map((edge) => `${id}#${partIds.edge(edge.id)}`),
        ]);
      } else if (placement === "main" && beat.id === scene.beats.at(-1)?.id) {
        spotlight.set(beat.id, [...allNodes, ...allEdges, ...allCrosses].map((part) => `${id}#${part}`));
      }
      if (changes.length > 0) partChanges.set(beat.id, changes);
    }
    result.set(scene.id, {
      node: {
        id,
        beatId: scene.beats[0]!.id,
        componentType,
        props: props as unknown as Record<string, unknown>,
        layoutIntent: placement === "aside" ? { region: "aside" } : { region: "content" },
      },
      placement,
      partChanges,
      spotlight,
      revealedSteps,
    });
  });
  return result;
}
