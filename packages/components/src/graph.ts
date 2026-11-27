import type { ConnectorSpec, DiagramGraph, DiagramLabel, DiagramSpec } from "@aniany/contracts";
import type { SolvedPart } from "@aniany/figures";

/**
 * DiagramGraph + 求解结果 → DiagramSpec（渲染层输入）。
 *
 * - part.at 用求解后的位置；
 * - 带 render 的 distance 约束转成 connector（连杆）；
 * - graph.connectors 是只渲染、不参与求解的连线（如链条）。
 */
export interface GraphToSpecOptions {
  canvas?: { width: number; height: number };
  labels?: DiagramLabel[];
}

export function graphToDiagramSpec(
  graph: DiagramGraph,
  solved: SolvedPart[],
  options: GraphToSpecOptions = {}
): DiagramSpec {
  const byId = new Map(solved.map((p) => [p.id, p]));

  const symbols = graph.parts.map((part) => {
    const s = byId.get(part.id);
    return s ? { ...part, at: s.at } : { ...part };
  });

  const connectors: ConnectorSpec[] = [...(graph.connectors ?? [])];

  for (const c of graph.constraints) {
    if (c.kind !== "distance" || !c.render) continue;
    connectors.push({
      id: c.id,
      from: { ref: c.a.part, pin: c.a.pin },
      to: { ref: c.b.part, pin: c.b.pin },
      ...(c.render.route ? { route: c.render.route } : {}),
      ...(c.render.style ? { style: c.render.style } : {}),
      ...(c.render.arrow ? { arrow: c.render.arrow } : {}),
    });
  }

  return {
    canvas: options.canvas ?? graph.canvas ?? { width: 400, height: 240 },
    symbols,
    connectors,
    ...(options.labels ? { labels: options.labels } : {}),
  };
}
