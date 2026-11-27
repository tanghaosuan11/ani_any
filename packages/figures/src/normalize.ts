import {
  FigureGraphSchema,
  FigurePlanSchema,
  type Diagnostic,
  type FigureGraph,
  type FigureNode,
  type FigureEdge,
  type FigureGraphAnnotation,
} from "@aniany/contracts";

/**
 * FigurePlan（LLM DSL）→ FigureGraph（编译器 IR）的归一化与校验。
 *
 * - 纯函数、确定性：同输入同输出；不产生坐标。
 * - 只做结构/引用校验；领域规则（电路/力学…）由 DomainPack 负责。
 */

export interface NormalizeOptions {
  /** 可选：符号 id → 端口名列表，用于校验 relation 的 port。 */
  portResolver?: (symbol: string) => string[] | undefined;
}

export interface NormalizeResult {
  graph?: FigureGraph;
  diagnostics: Diagnostic[];
}

function error(code: string, message: string, targetRef?: string): Diagnostic {
  return { code, severity: "error", message, ...(targetRef ? { targetRef } : {}) };
}

function warn(code: string, message: string, targetRef?: string): Diagnostic {
  return { code, severity: "warning", message, ...(targetRef ? { targetRef } : {}) };
}

function formatSchemaError(prefix: string, issues: Array<{ path: Array<string | number | symbol>; message: string }>): string {
  return `${prefix}：${issues.map((i) => `${i.path.map(String).join(".") || "(root)"}: ${i.message}`).join("; ")}`;
}

/** 校验 FigureGraph 本身（不依赖符号库）。 */
export function validateFigureGraph(graph: FigureGraph): Diagnostic[] {
  const issues: Diagnostic[] = [];
  const nodes = new Map<string, FigureNode>();

  for (const node of graph.nodes ?? []) {
    if (nodes.has(node.id)) {
      issues.push(error("FIGURE_DUPLICATE_ID", `node id 重复：${node.id}`, node.id));
      continue;
    }
    nodes.set(node.id, node);
  }

  const edgeIds = new Set<string>();
  for (const edge of graph.edges ?? []) {
    if (edgeIds.has(edge.id)) {
      issues.push(error("FIGURE_DUPLICATE_ID", `edge id 重复：${edge.id}`, edge.id));
    }
    edgeIds.add(edge.id);
    if (!nodes.has(edge.from.node)) {
      issues.push(error("FIGURE_UNKNOWN_NODE", `edge ${edge.id} 的起点不存在：${edge.from.node}`, edge.id));
    }
    if (!nodes.has(edge.to.node)) {
      issues.push(error("FIGURE_UNKNOWN_NODE", `edge ${edge.id} 的终点不存在：${edge.to.node}`, edge.id));
    }
    if (edge.from.node === edge.to.node && edge.from.port === edge.to.port) {
      issues.push(warn("FIGURE_SELF_LOOP", `edge ${edge.id} 两端是同一个节点/端口`, edge.id));
    }
  }

  const groupIds = new Set<string>();
  for (const group of graph.groups ?? []) {
    if (groupIds.has(group.id)) {
      issues.push(error("FIGURE_DUPLICATE_ID", `group id 重复：${group.id}`, group.id));
    }
    groupIds.add(group.id);
    for (const nodeId of group.nodes) {
      if (!nodes.has(nodeId)) {
        issues.push(error("FIGURE_UNKNOWN_NODE", `group ${group.id} 引用了不存在的 node ${nodeId}`, group.id));
      }
    }
  }

  const constraintIds = new Set<string>();
  for (const constraint of graph.constraints ?? []) {
    if (constraintIds.has(constraint.id)) {
      issues.push(error("FIGURE_DUPLICATE_ID", `constraint id 重复：${constraint.id}`, constraint.id));
    }
    constraintIds.add(constraint.id);
    if (!nodes.has(constraint.a.node)) {
      issues.push(error("FIGURE_UNKNOWN_NODE", `constraint ${constraint.id} 的 a 不存在：${constraint.a.node}`, constraint.id));
    }
    if (!nodes.has(constraint.b.node)) {
      issues.push(error("FIGURE_UNKNOWN_NODE", `constraint ${constraint.id} 的 b 不存在：${constraint.b.node}`, constraint.id));
    }
  }

  const annotationIds = new Set<string>();
  for (const annotation of graph.annotations ?? []) {
    if (annotationIds.has(annotation.id)) {
      issues.push(error("FIGURE_DUPLICATE_ID", `annotation id 重复：${annotation.id}`, annotation.id));
    }
    annotationIds.add(annotation.id);
    if (annotation.target && !nodes.has(annotation.target.node)) {
      issues.push(error("FIGURE_UNKNOWN_NODE", `annotation ${annotation.id} 的目标不存在：${annotation.target.node}`, annotation.id));
    }
  }

  return issues;
}

/**
 * FigurePlan → FigureGraph。
 * 结构/引用错误写入 diagnostics；有 error 时调用方不应继续编译。
 */
export function normalizeFigurePlan(input: unknown, options: NormalizeOptions = {}): NormalizeResult {
  const parsed = FigurePlanSchema.safeParse(input);
  if (!parsed.success) {
    return { diagnostics: [error("FIGURE_INVALID_PLAN", formatSchemaError("FigurePlan 不合法", parsed.error.issues))] };
  }
  const plan = parsed.data;
  const issues: Diagnostic[] = [];

  const entityById = new Map<string, (typeof plan.entities)[number]>();
  for (const entity of plan.entities) {
    if (entityById.has(entity.id)) {
      issues.push(error("FIGURE_DUPLICATE_ID", `entity id 重复：${entity.id}`, entity.id));
      continue;
    }
    entityById.set(entity.id, entity);
  }

  const portsOf = (entityId: string): string[] | undefined => {
    const entity = entityById.get(entityId);
    if (!entity?.symbol) return undefined;
    return options.portResolver?.(entity.symbol);
  };

  const nodes: FigureNode[] = [];
  for (const entity of entityById.values()) {
    const ports = portsOf(entity.id);
    nodes.push({
      id: entity.id,
      kind: entity.role ?? "entity",
      ...(entity.symbol ? { symbol: entity.symbol } : {}),
      ...(ports ? { ports } : {}),
      ...(entity.data ? { data: entity.data } : {}),
      ...(entity.style ? { style: entity.style } : {}),
    });
  }

  const relationIds = new Set<string>();
  const edges: FigureEdge[] = [];
  for (const relation of plan.relations ?? []) {
    if (relationIds.has(relation.id)) {
      issues.push(error("FIGURE_DUPLICATE_ID", `relation id 重复：${relation.id}`, relation.id));
      continue;
    }
    relationIds.add(relation.id);

    if (!entityById.has(relation.from.entity)) {
      issues.push(error("FIGURE_UNKNOWN_ENTITY", `relation ${relation.id} 的起点不存在：${relation.from.entity}`, relation.id));
      continue;
    }
    if (!entityById.has(relation.to.entity)) {
      issues.push(error("FIGURE_UNKNOWN_ENTITY", `relation ${relation.id} 的终点不存在：${relation.to.entity}`, relation.id));
      continue;
    }

    for (const endpoint of [relation.from, relation.to]) {
      if (!endpoint.port) continue;
      const ports = portsOf(endpoint.entity);
      if (ports && !ports.includes(endpoint.port)) {
        issues.push(error("FIGURE_UNKNOWN_PORT", `relation ${relation.id} 引用了 ${endpoint.entity} 上不存在的 port ${endpoint.port}`, relation.id));
      }
    }

    edges.push({
      id: relation.id,
      from: { node: relation.from.entity, ...(relation.from.port ? { port: relation.from.port } : {}) },
      to: { node: relation.to.entity, ...(relation.to.port ? { port: relation.to.port } : {}) },
      kind: relation.kind,
      ...(relation.direction ? { direction: relation.direction } : {}),
      ...(relation.label ? { label: relation.label } : {}),
      ...(relation.style ? { style: relation.style } : {}),
    });
  }

  const annotationIds = new Set<string>();
  const textAnnotations: FigureGraphAnnotation[] = [];
  for (const annotation of plan.annotations ?? []) {
    if (annotationIds.has(annotation.id)) {
      issues.push(error("FIGURE_DUPLICATE_ID", `annotation id 重复：${annotation.id}`, annotation.id));
      continue;
    }
    annotationIds.add(annotation.id);
    if (annotation.target && !entityById.has(annotation.target.entity)) {
      issues.push(error("FIGURE_UNKNOWN_ENTITY", `annotation ${annotation.id} 的目标不存在：${annotation.target.entity}`, annotation.id));
      continue;
    }
    textAnnotations.push({
      id: annotation.id,
      ...(annotation.target
        ? { target: { node: annotation.target.entity, ...(annotation.target.port ? { port: annotation.target.port } : {}) } }
        : {}),
      text: annotation.text,
      ...(annotation.placement ? { placement: annotation.placement } : {}),
    });
  }

  // entity.label → annotation。实体名是身份，显式 annotation 是补充说明，两者可以并存；
  // 只有同一节点上文本完全相同的标注才去重。实体名排在前面：先占好位置，补充说明再让位。
  const annotationTexts = new Set((plan.annotations ?? []).map((annotation) => annotation.text));
  const entityLabels: FigureGraphAnnotation[] = [];
  for (const entity of plan.entities ?? []) {
    if (!entity.label || annotationTexts.has(entity.label) || !entityById.has(entity.id)) continue;
    const id = `label-${entity.id}`;
    if (annotationIds.has(id)) continue;
    annotationIds.add(id);
    entityLabels.push({
      id,
      target: { node: entity.id },
      text: entity.label,
      placement: "above",
    });
  }
  const annotations = [...entityLabels, ...textAnnotations];

  const interactionIds = new Set<string>();
  for (const interaction of plan.interactions ?? []) {
    if (interactionIds.has(interaction.id)) {
      issues.push(error("FIGURE_DUPLICATE_ID", `interaction id 重复：${interaction.id}`, interaction.id));
    }
    interactionIds.add(interaction.id);
    if (!entityById.has(interaction.target)) {
      issues.push(error("FIGURE_UNKNOWN_ENTITY", `interaction ${interaction.id} 的目标不存在：${interaction.target}`, interaction.id));
    }
  }

  if (nodes.length === 0) {
    issues.push(error("FIGURE_EMPTY", "FigurePlan 没有可用的 entity"));
    return { diagnostics: issues };
  }

  const graphCandidate = {
    schemaVersion: "figure-graph/1" as const,
    domain: plan.domain,
    archetype: plan.archetype,
    nodes,
    edges,
    ...(annotations.length > 0 ? { annotations } : {}),
    ...(plan.layout ? { layoutHints: plan.layout } : {}),
  };

  const graphParsed = FigureGraphSchema.safeParse(graphCandidate);
  if (!graphParsed.success) {
    issues.push(error("FIGURE_INVALID_GRAPH", formatSchemaError("归一化后的 FigureGraph 不合法", graphParsed.error.issues)));
    return { diagnostics: issues };
  }

  const graph = graphParsed.data as FigureGraph;
  issues.push(...validateFigureGraph(graph));
  return { graph, diagnostics: issues };
}
