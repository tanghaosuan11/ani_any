import type { ContentModel, Diagnostic, KnowledgePack, Step } from "@aniany/contracts";

/**
 * 内容层只读校验：引用完整性、解释映射、按路径的覆盖率。
 * 只依赖合同，不 import 任何 Stage；生产流水线不调用，供审计/回归/调试器使用。
 */

export type ContentPath = "solver" | "derivation" | "choice" | "narrative";

export interface ContentStats {
  path: ContentPath;
  steps: number;
  claims: number;
  relations: number;
  sections: number;
  stepsWithClaims: number;
  stepsWithRelations: number;
  referencedClaims: number;
  referencedRelations: number;
  /** 被 Step 引用的 Claim / 全部 Claim。 */
  claimRefCoverage: number;
  /** 带 claimRefs 的 Step / 全部 Step。 */
  stepClaimCoverage: number;
  /** 被 Step 引用的 Relation / 全部 Relation。 */
  relationCoverage: number;
}

export interface MustExplainCoverage {
  covered: string[];
  missing: string[];
}

/** 显式 Claim→Claim 关系才计入链；Concept 关系统一记 unknown，不猜。 */
export interface ClaimChainCoverage {
  covered: string[];
  missing: string[];
  /** 两端都在 mustExplain 且都有 Step 的显式 Claim 关系数。 */
  chains: number;
  /** 有 Step、但没有显式 Claim 链连接的 mustExplain。 */
  unknown: string[];
}

export interface ContentAudit {
  stats: ContentStats;
  mustExplain: MustExplainCoverage;
  chain: ClaimChainCoverage;
  diagnostics: Diagnostic[];
}

/** 内容生成路径：solver 优先于 derivation，再 choice，其余 narrative/procedural。 */
export function contentPathOf(model: ContentModel): ContentPath {
  if (model.domainPayload) return "solver";
  if (model.steps?.some((step) => step.kind === "derivation")) return "derivation";
  if (model.steps?.some((step) => step.kind === "assessment")) return "choice";
  return "narrative";
}

function ratio(part: number, total: number): number {
  return total > 0 ? Math.round((part / total) * 100) / 100 : 1;
}

export function contentStats(model: ContentModel): ContentStats {
  const steps = model.steps ?? [];
  const claims = model.claims ?? [];
  const relations = model.relations ?? [];
  const claimIds = new Set(claims.map((claim) => claim.id));
  const relationIds = new Set(relations.map((relation) => relation.id));
  const referencedClaims = new Set<string>();
  const referencedRelations = new Set<string>();
  let stepsWithClaims = 0;
  let stepsWithRelations = 0;
  for (const step of steps) {
    const stepClaims = (step.claimRefs ?? []).filter((id) => claimIds.has(id));
    const stepRelations = (step.relationRefs ?? []).filter((id) => relationIds.has(id));
    if (stepClaims.length > 0) stepsWithClaims += 1;
    if (stepRelations.length > 0) stepsWithRelations += 1;
    for (const id of stepClaims) referencedClaims.add(id);
    for (const id of stepRelations) referencedRelations.add(id);
  }
  return {
    path: contentPathOf(model),
    steps: steps.length,
    claims: claims.length,
    relations: relations.length,
    sections: model.sections?.length ?? 0,
    stepsWithClaims,
    stepsWithRelations,
    referencedClaims: referencedClaims.size,
    referencedRelations: referencedRelations.size,
    claimRefCoverage: ratio(referencedClaims.size, claims.length),
    stepClaimCoverage: ratio(stepsWithClaims, steps.length),
    relationCoverage: ratio(referencedRelations.size, relations.length),
  };
}

function diagnostic(
  code: string,
  severity: Diagnostic["severity"],
  message: string,
  targetRef?: string
): Diagnostic {
  return { code, severity, message, ...(targetRef ? { targetRef } : {}) };
}

/** 校验 Step 的显式引用：claim / relation / section / relation 端点。未知引用是 error。 */
export function validateContentReferences(model: ContentModel): Diagnostic[] {
  const diagnostics: Diagnostic[] = [];
  const claimIds = new Set((model.claims ?? []).map((claim) => claim.id));
  const relationIds = new Set((model.relations ?? []).map((relation) => relation.id));
  const sectionIds = new Set((model.sections ?? []).map((section) => section.id));
  const entityIds = new Set((model.entities ?? []).map((entity) => entity.id));
  const refIds = new Set([...entityIds, ...claimIds]);

  for (const relation of model.relations ?? []) {
    if (relation.fromRef && !refIds.has(relation.fromRef)) {
      diagnostics.push(diagnostic("CONTENT_UNKNOWN_RELATION_ENDPOINT", "error", `关系 ${relation.id} 的 fromRef 不存在：${relation.fromRef}`, relation.id));
    }
    if (relation.toRef && !refIds.has(relation.toRef)) {
      diagnostics.push(diagnostic("CONTENT_UNKNOWN_RELATION_ENDPOINT", "error", `关系 ${relation.id} 的 toRef 不存在：${relation.toRef}`, relation.id));
    }
  }

  for (const step of model.steps ?? []) {
    for (const claimId of step.claimRefs ?? []) {
      if (!claimIds.has(claimId)) {
        diagnostics.push(diagnostic("CONTENT_UNKNOWN_CLAIM_REF", "error", `步骤 ${step.id} 引用了不存在的主张：${claimId}`, step.id));
      }
    }
    for (const relationId of step.relationRefs ?? []) {
      if (!relationIds.has(relationId)) {
        diagnostics.push(diagnostic("CONTENT_UNKNOWN_RELATION_REF", "error", `步骤 ${step.id} 引用了不存在的关系：${relationId}`, step.id));
      }
    }
    if (step.section && !sectionIds.has(step.section)) {
      diagnostics.push(diagnostic("CONTENT_UNKNOWN_SECTION_REF", "warning", `步骤 ${step.id} 引用了不存在的小问：${step.section}`, step.id));
    }
  }
  return diagnostics;
}

function reasonId(index: number): string {
  return `step-reason-${index + 1}`;
}

/**
 * 校验 Knowledge.conclusion.explanation 与 ContentModel reason Step 的投影。
 * 只在 narrative 路径检查（solver/derivation/choice 不走 explanation 映射）。
 */
export function validateExplanationSupport(knowledge: KnowledgePack, model: ContentModel): Diagnostic[] {
  if (contentPathOf(model) !== "narrative") return [];
  const conclusion = knowledge.conclusion;
  const explanations = conclusion?.explanation ?? [];
  if (explanations.length === 0) return [];
  const diagnostics: Diagnostic[] = [];
  const refs = conclusion?.explanationClaimRefs ?? [];
  const claimIds = new Set(knowledge.claims.map((claim) => claim.id));
  const steps = new Map((model.steps ?? []).map((step) => [step.id, step]));

  if (refs.length > 0 && refs.length !== explanations.length) {
    diagnostics.push(
      diagnostic(
        "EXPLANATION_REFS_LENGTH_MISMATCH",
        "warning",
        `explanation 有 ${explanations.length} 条，explanationClaimRefs 有 ${refs.length} 条`
      )
    );
  }

  explanations.forEach((_text, index) => {
    const step = steps.get(reasonId(index));
    const refsForReason = refs[index] ?? [];
    for (const claimId of refsForReason) {
      if (!claimIds.has(claimId)) {
        diagnostics.push(
          diagnostic(
            "EXPLANATION_UNKNOWN_CLAIM",
            "warning",
            `第 ${index + 1} 条解释引用了不存在的主张：${claimId}`,
            reasonId(index)
          )
        );
      }
    }
    if (!step) {
      diagnostics.push(
        diagnostic("EXPLANATION_STEP_MISSING", "warning", `第 ${index + 1} 条解释没有对应的 reason Step`, reasonId(index))
      );
      return;
    }
    const projected = new Set(step.claimRefs ?? []);
    for (const claimId of refsForReason) {
      if (claimIds.has(claimId) && !projected.has(claimId)) {
        diagnostics.push(
          diagnostic(
            "EXPLANATION_REF_NOT_PROJECTED",
            "warning",
            `第 ${index + 1} 条解释的依据 ${claimId} 没有投影到 ${step.id}`,
            step.id
          )
        );
      }
    }
    if (refsForReason.filter((id) => claimIds.has(id)).length === 0) {
      diagnostics.push(
        diagnostic("EXPLANATION_NO_EVIDENCE", "info", `第 ${index + 1} 条解释没有可追溯的主张`, step.id)
      );
    }
  });
  return diagnostics;
}

/** 预注册的 must-explain Claim 是否至少被一个 Step 引用。 */
export function measureMustExplainCoverage(model: ContentModel, mustExplain: readonly string[]): MustExplainCoverage {
  const used = new Set<string>();
  for (const step of model.steps ?? []) for (const id of step.claimRefs ?? []) used.add(id);
  const covered: string[] = [];
  const missing: string[] = [];
  for (const id of mustExplain) (used.has(id) ? covered : missing).push(id);
  return { covered, missing };
}

/**
 * 链覆盖：只认 Knowledge 里两端都是 Claim 的显式 Relation；Concept 关系不计，
 * 不会把「概念图」伪装成「论证链」。
 */
export function measureClaimChainCoverage(
  knowledge: KnowledgePack,
  model: ContentModel,
  mustExplain: readonly string[]
): ClaimChainCoverage {
  const coverage = measureMustExplainCoverage(model, mustExplain);
  const covered = new Set(coverage.covered);
  const claimIds = new Set(knowledge.claims.map((claim) => claim.id));
  const pairs = new Set<string>();
  const linked = new Set<string>();
  for (const relation of knowledge.relations) {
    if (!claimIds.has(relation.fromRef) || !claimIds.has(relation.toRef)) continue;
    if (!covered.has(relation.fromRef) || !covered.has(relation.toRef)) continue;
    pairs.add(`${relation.fromRef}->${relation.toRef}`);
    linked.add(relation.fromRef);
    linked.add(relation.toRef);
  }
  return {
    covered: coverage.covered,
    missing: coverage.missing,
    chains: pairs.size,
    unknown: coverage.covered.filter((id) => !linked.has(id)),
  };
}

export function validateContent(
  knowledge: KnowledgePack,
  model: ContentModel,
  mustExplain: readonly string[] = []
): ContentAudit {
  return {
    stats: contentStats(model),
    mustExplain: measureMustExplainCoverage(model, mustExplain),
    chain: measureClaimChainCoverage(knowledge, model, mustExplain),
    diagnostics: [...validateContentReferences(model), ...validateExplanationSupport(knowledge, model)],
  };
}
