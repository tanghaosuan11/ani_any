export interface StageShape {
  id: string;
  kind: string;
  dependencies: ReadonlyArray<{ stageId: string }>;
}

export interface StageImpactShape {
  stageId: string;
  editable: boolean;
  /** 下游确定性阶段：保存后会按当前代码重算。 */
  recompute: string[];
  /** 下游模型阶段：沿用旧产物，不会重调模型，改动传播在这里断掉。 */
  reuse: string[];
}

/** 下游阶段分类：确定性阶段会被现算重跑，模型阶段沿用旧产物。 */
export function classifyImpact(stages: readonly StageShape[], stageId: string): Omit<StageImpactShape, "stageId" | "editable"> {
  const dependents = new Map<string, StageShape[]>();
  for (const stage of stages) {
    for (const dependency of stage.dependencies) {
      const list = dependents.get(dependency.stageId) ?? [];
      list.push(stage);
      dependents.set(dependency.stageId, list);
    }
  }
  const seen = new Set<string>();
  const queue = [...(dependents.get(stageId) ?? [])];
  while (queue.length > 0) {
    const stage = queue.shift()!;
    if (seen.has(stage.id)) continue;
    seen.add(stage.id);
    queue.push(...(dependents.get(stage.id) ?? []));
  }
  const downstream = stages.filter((stage) => seen.has(stage.id));
  return {
    recompute: downstream.filter((stage) => stage.kind !== "model").map((stage) => stage.id),
    reuse: downstream.filter((stage) => stage.kind === "model").map((stage) => stage.id),
  };
}

export function planEdit(stages: readonly StageShape[], stageId: string): StageImpactShape {
  const stage = stages.find((candidate) => candidate.id === stageId);
  if (!stage) throw new Error(`未知阶段：${stageId}`);
  return { stageId, editable: stage.kind === "model", ...classifyImpact(stages, stageId) };
}
