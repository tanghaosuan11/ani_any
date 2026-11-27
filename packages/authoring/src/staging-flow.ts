import { flowCrossPart, flowEdgePart, flowNodePart, type Diagnostic, type FlowMaterialChart, type LessonBeat, type SceneDocument } from "@aniany/contracts";

/**
 * FlowMaterial 的逐拍编排：节点按 Beat 出现，边在两端可见后出现，错误节点带叉。
 *
 * 只生成子部件 show/hide 与 spotlight；具体组件由 Binding 层选择。
 */

type PartChange = NonNullable<SceneDocument["scenes"][number]["beats"][number]["partChanges"]>[number];

export interface FlowChoreography {
  partChanges: Map<string, PartChange[]>;
  spotlight: Map<string, string[]>;
  diagnostics: Diagnostic[];
}

function beatsByStep(beats: readonly LessonBeat[]): Map<string, string[]> {
  const result = new Map<string, string[]>();
  for (const beat of beats) {
    const ids = result.get(beat.stepRef) ?? [];
    ids.push(beat.id);
    result.set(beat.stepRef, ids);
  }
  return result;
}

export function planFlowChoreography(
  chart: FlowMaterialChart,
  beats: readonly LessonBeat[],
  nodeId: string
): FlowChoreography {
  const diagnostics: Diagnostic[] = [];
  const beatIndex = new Map(beats.map((beat, index) => [beat.id, index]));
  const byStep = beatsByStep(beats);
  const nodeById = new Map(chart.nodes.map((node) => [node.id, node]));

  const landingOf = (nodeIdValue: string): string | undefined => {
    const node = nodeById.get(nodeIdValue);
    if (!node) return undefined;
    if (node.beatRef && beatIndex.has(node.beatRef)) return node.beatRef;
    const ids = byStep.get(node.stepRef) ?? [];
    return ids[0];
  };

  const landing = new Map<string, string>();
  for (const node of chart.nodes) {
    const beatId = landingOf(node.id);
    if (beatId) landing.set(node.id, beatId);
    else {
      diagnostics.push({
        code: "FLOW_NODE_NO_BEAT",
        severity: "warning",
        message: `Flow 节点 ${node.id} 没有可用 Beat，已从逐拍编排中跳过`,
        targetRef: node.id,
      });
    }
  }

  // wrong 节点没有显式落点时，跟随入边的主线节点。
  for (const node of chart.nodes) {
    if (node.kind !== "wrong" || landing.has(node.id)) continue;
    const source = chart.edges.find((edge) => edge.to === node.id && nodeById.get(edge.from)?.kind !== "wrong")?.from;
    const beatId = source ? landing.get(source) : undefined;
    if (beatId) landing.set(node.id, beatId);
    else {
      diagnostics.push({
        code: "FLOW_WRONG_NO_BEAT",
        severity: "warning",
        message: `Flow 错误节点 ${node.id} 没有可用 Beat，已跳过`,
        targetRef: node.id,
      });
    }
  }

  const order = new Map<string, number>();
  [...chart.mainPath, ...chart.nodes.map((node) => node.id)].forEach((id, index) => {
    if (!order.has(id)) order.set(id, index);
  });

  const shown = new Set<string>();
  const shownEdges = new Set<string>();
  const shownCrosses = new Set<string>();
  const partChanges = new Map<string, PartChange[]>();
  const spotlight = new Map<string, string[]>();
  const allNodes = chart.nodes.map((node) => `${nodeId}#${flowNodePart(node.id)}`);
  const allEdges = chart.edges.map((edge) => `${nodeId}#${flowEdgePart(edge.id)}`);
  const allCrosses = chart.nodes.filter((node) => node.kind === "wrong").map((node) => `${nodeId}#${flowCrossPart(node.id)}`);

  beats.forEach((beat, index) => {
    const changes: PartChange[] = [];
    if (index === 0) {
      for (const part of [...allNodes, ...allEdges, ...allCrosses]) {
        changes.push({ part, action: "hide", sentence: 0, group: 0 });
      }
    }

    const fresh = chart.nodes
      .filter((node) => landing.get(node.id) === beat.id)
      .sort((a, b) => (order.get(a.id) ?? 0) - (order.get(b.id) ?? 0));
    for (const node of fresh) {
      const part = `${nodeId}#${flowNodePart(node.id)}`;
      if (shown.has(part)) continue;
      shown.add(part);
      changes.push({ part, action: "show", sentence: 0, group: 0 });
    }

    for (const edge of chart.edges) {
      const part = `${nodeId}#${flowEdgePart(edge.id)}`;
      if (shownEdges.has(part)) continue;
      const from = `${nodeId}#${flowNodePart(edge.from)}`;
      const to = `${nodeId}#${flowNodePart(edge.to)}`;
      if (!shown.has(from) || !shown.has(to)) continue;
      shownEdges.add(part);
      changes.push({ part, action: "show", sentence: 0, group: 1 });
    }

    for (const node of chart.nodes) {
      if (node.kind !== "wrong") continue;
      const nodePart = `${nodeId}#${flowNodePart(node.id)}`;
      const crossPart = `${nodeId}#${flowCrossPart(node.id)}`;
      if (!shown.has(nodePart) || shownCrosses.has(crossPart)) continue;
      shownCrosses.add(crossPart);
      changes.push({ part: crossPart, action: "show", sentence: 0, group: 1 });
    }

    const active = chart.nodes.filter((node) => node.kind !== "wrong" && (node.beatRef === beat.id || node.stepRef === beat.stepRef));
    if (active.length > 0) {
      const activeIds = new Set(active.map((node) => node.id));
      spotlight.set(beat.id, [
        ...active.map((node) => `${nodeId}#${flowNodePart(node.id)}`),
        ...chart.edges
          .filter(
            (edge) =>
              (activeIds.has(edge.from) || activeIds.has(edge.to)) &&
              shown.has(`${nodeId}#${flowNodePart(edge.from)}`) &&
              shown.has(`${nodeId}#${flowNodePart(edge.to)}`)
          )
          .map((edge) => `${nodeId}#${flowEdgePart(edge.id)}`),
      ]);
    }

    if (changes.length > 0) partChanges.set(beat.id, changes);
  });

  return { partChanges, spotlight, diagnostics };
}
