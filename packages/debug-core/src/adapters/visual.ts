import {
  FigurePlanBundleSchema,
  FlowPlanBundleSchema,
  ScenarioBundleSchema,
  type FigurePlanBundle,
  type FlowPlanBundle,
  type ScenarioBundle,
} from "@aniany/contracts";
import type { ArtifactKindAdapter, SummaryRow, ViewBlock } from "@aniany/debug-contracts";
import { at, lengthOf, row, text } from "./helpers";
import { listBlock, table } from "./authoring";

function figureBlocks(bundle: FigurePlanBundle): ViewBlock[] {
  const blocks: ViewBlock[] = [];
  for (const [index, entry] of bundle.plans.entries()) {
    const plan = entry.plan;
    const title = [`图 ${index + 1}`, entry.domain ?? bundle.domain, entry.capability, entry.beatId ? `beat ${entry.beatId}` : undefined]
      .filter(Boolean)
      .join(" · ");
    blocks.push({
      kind: "graph",
      title,
      nodes: plan.entities.map((entity) => ({
        id: entity.id,
        label: entity.label ?? entity.symbol ?? entity.role ?? entity.id,
        ...(entity.role ?? entity.symbol ? { kind: entity.role ?? entity.symbol } : {}),
      })),
      edges: plan.relations.map((relation) => ({
        from: relation.from.entity,
        to: relation.to.entity,
        ...(relation.label ? { label: relation.label } : {}),
        kind: relation.kind,
      })),
    });
    if (plan.annotations && plan.annotations.length > 0) {
      blocks.push(
        table(
          "标注",
          ["id", "target", "text", "placement"],
          plan.annotations.map((annotation) => [
            annotation.id,
            annotation.target ? `${annotation.target.entity}${annotation.target.port ? `#${annotation.target.port}` : ""}` : "",
            annotation.text,
            annotation.placement ?? "",
          ])
        )
      );
    }
  }
  if (blocks.length === 0) blocks.push(listBlock("图任务", ["这次运行没有图计划（未注入模型、失败或不合格）。"]));
  return blocks;
}

function scenarioBlocks(bundle: ScenarioBundle): ViewBlock[] {
  const blocks: ViewBlock[] = [];
  for (const panel of bundle.panels) {
    const entities = new Map(panel.visual.entities.map((entity) => [entity.id, entity]));
    const tags = new Map((panel.visual.tags ?? []).map((tag) => [tag.id, tag]));
    const relations = new Map((panel.visual.relations ?? []).map((relation) => [relation.id, relation]));
    const marks = new Map((panel.visual.marks ?? []).map((mark) => [mark.id, mark]));
    const entityLabel = (id: string): string => entities.get(id)?.label ?? id;
    const labelOf = (id: string): string => {
      const entity = entities.get(id);
      if (entity) return entity.label;
      const tag = tags.get(id);
      if (tag) return `${entityLabel(tag.entity)}：${tag.text}`;
      const relation = relations.get(id);
      if (relation) {
        const arrow = relation.blocked ? "⊣" : "→";
        return `${entityLabel(relation.from)}${arrow}${entityLabel(relation.to)}${relation.label ? `（${relation.label}）` : ""}`;
      }
      const mark = marks.get(id);
      if (mark) return `${entityLabel(mark.entity)} ${mark.kind === "tick" ? "✓" : "✗"}`;
      return id;
    };
    blocks.push({
      kind: "scenario",
      title: `情景 · ${panel.stepRef}`,
      columns: panel.visual.columns.map((column) => ({
        ...(column.title ? { title: column.title } : {}),
        entities: column.entities.flatMap((id) => {
          const entity = entities.get(id);
          if (!entity) return [];
          return [
            {
              id: entity.id,
              label: entity.label,
              kind: entity.kind,
              ...(entity.tone ? { tone: entity.tone } : {}),
              ...(entity.members ? { members: entity.members } : {}),
            },
          ];
        }),
      })),
      relations: (panel.visual.relations ?? []).map((relation) => ({
        from: entityLabel(relation.from),
        to: entityLabel(relation.to),
        ...(relation.label ? { label: relation.label } : {}),
        ...(relation.blocked ? { blocked: true } : {}),
      })),
      tags: (panel.visual.tags ?? []).map((tag) => ({
        entity: entityLabel(tag.entity),
        text: tag.text,
        ...(tag.tone ? { tone: tag.tone } : {}),
      })),
      marks: (panel.visual.marks ?? []).map((mark) => ({ entity: entityLabel(mark.entity), kind: mark.kind })),
      reveal: panel.reveal.map((group) => group.map(labelOf)),
    });
  }
  if (blocks.length === 0) blocks.push(listBlock("情景面板", ["这次运行没有情景面板。"]));
  return blocks;
}

function flowBlocks(bundle: FlowPlanBundle): ViewBlock[] {
  if (!bundle.chart) return [listBlock("解题流程图", ["这次运行没有流程图（未注入模型、失败或不合格）。"])];
  return [
    {
      kind: "graph",
      title: "解题流程图",
      nodes: bundle.chart.nodes.map((node) => ({ id: node.id, label: node.text, kind: node.kind })),
      edges: bundle.chart.edges.map((edge) => ({
        from: edge.from,
        to: edge.to,
        ...(edge.label ? { label: edge.label } : {}),
      })),
    },
  ];
}

export const figurePlanBundleAdapter: ArtifactKindAdapter<FigurePlanBundle> = {
  kind: "figure-plan-bundle",
  schema: FigurePlanBundleSchema,
  summary(payload) {
    const rows: SummaryRow[] = [];
    row(rows, "领域", at(payload, "domain") as string | undefined);
    row(rows, "图任务", lengthOf(at(payload, "plans")));
    return rows;
  },
  blocks: (payload) => figureBlocks(payload),
  edit: { whole: true },
  capabilities: { model: true },
};

export const scenarioBundleAdapter: ArtifactKindAdapter<ScenarioBundle> = {
  kind: "scenario-bundle",
  schema: ScenarioBundleSchema,
  summary(payload) {
    const rows: SummaryRow[] = [];
    row(rows, "情景面板", lengthOf(at(payload, "panels")));
    return rows;
  },
  blocks: (payload) => scenarioBlocks(payload),
  edit: { whole: true },
  capabilities: { model: true },
};

export const flowPlanBundleAdapter: ArtifactKindAdapter<FlowPlanBundle> = {
  kind: "flow-plan",
  schema: FlowPlanBundleSchema,
  summary(payload) {
    const rows: SummaryRow[] = [];
    row(rows, "流程节点", lengthOf(at(payload, "chart", "nodes")));
    row(rows, "流程边", lengthOf(at(payload, "chart", "edges")));
    return rows;
  },
  blocks: (payload) => flowBlocks(payload),
  edit: { whole: true },
  capabilities: { model: true },
};

export { text };
