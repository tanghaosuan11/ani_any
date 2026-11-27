import {
  toRelationKind,
  type ContentModel,
  type DerivationBundle,
  type Diagnostic,
  type DomainPack,
  type KnowledgePack,
  type MaterialBlock,
  type ProblemFrame,
  type SourceBundle,
  type SourceSpan,
  type Step,
} from "@aniany/contracts";
import { assessmentSteps, claimsOnSpan, withClaims } from "./content-model-assessments";
import { projectExplanationUnits } from "./explanation-units";
import { looksLikeComputation } from "./question-signals";

/** 求解器命中的步骤（可选：没有求解器解得出来时返回 undefined）。 */
export interface SolverSteps {
  steps: Step[];
  effectiveFrame: ProblemFrame;
  domainPayload: ContentModel["domainPayload"];
  answer?: ContentModel["answer"];
}

/** 按顺序尝试确定性求解器；第一个解得出的接管步骤。 */
export function solverSteps(
  solvers: readonly DomainPack[],
  source: SourceBundle,
  frame: ProblemFrame
): SolverSteps | undefined {
  for (const domainPack of solvers) {
    const solution = domainPack.semantic!.solve(source.request.question ?? "");
    if (!solution.steps || solution.steps.length === 0) continue;
    const last = solution.steps.at(-1);
    return {
      steps: solution.steps.map((step, index) => ({
        id: `step-${index + 1}`,
        kind: "derivation",
        title: step.title,
        description: step.description,
        formula: step.formula,
        transform: step.transform,
      })),
      effectiveFrame: {
        ...frame,
        contentKind: "computed",
        domainPackId: frame.domainPackId ?? domainPack.id,
      },
      domainPayload: {
        packId: domainPack.id,
        packVersion: domainPack.version,
        payload: solution.payload,
      },
      ...(last?.formula || last?.description
        ? { answer: { answer: last.formula ?? last.description!, confidence: "high" as const } }
        : {}),
    };
  }
  return undefined;
}

export interface ChoiceSteps {
  steps: Step[];
  answer?: ContentModel["answer"];
}

/** 选择题：至少有一个选项被评判时，按原文顺序逐项讲，最后给结论。 */
export function choiceSteps(input: {
  knowledge: KnowledgePack;
  spans: SourceSpan[];
  assessments: KnowledgePack["assessments"];
  diagnostics: Diagnostic[];
}): ChoiceSteps | undefined {
  const { knowledge, spans, diagnostics } = input;
  const assessments = input.assessments ?? [];
  const optionIds = spans.filter((span) => span.kind === "option").map((span) => span.id);
  const assessedOptions = new Set(assessments.map((assessment) => assessment.spanId).filter((id) => optionIds.includes(id)));
  if (assessedOptions.size === 0) return undefined;

  let answer: ContentModel["answer"];
  if (knowledge.conclusion) answer = knowledge.conclusion;
  const correct = assessments.filter((assessment) => assessment.verdict === "correct" && optionIds.includes(assessment.spanId));
  const correctReasons = correct.map((assessment) => assessment.reason);
  const conclusionStep: Step[] = knowledge.conclusion
    ? [{ id: "step-conclusion", kind: "conclusion", description: knowledge.conclusion.answer }]
    : [];
  const choiceConclusion = conclusionStep.map(({ description: _answer, ...step }): Step => ({
    ...step,
    subject: knowledge.conclusion!.answer,
    ...(correctReasons.length > 0 ? { description: correctReasons.join("；") } : {}),
    // 结论的理由就是判为正确的选项的理由，支撑它的主张随之而来。
    ...withClaims(correct.flatMap((assessment) => claimsOnSpan(knowledge.claims, spans, assessment.spanId))),
  }));
  const steps = [...assessmentSteps(assessments, spans, diagnostics, knowledge.claims), ...choiceConclusion];
  // 覆盖：每个选项都应有评判，漏判的选项会在讲解中缺失，必须显式暴露。
  for (const id of optionIds) {
    if (!assessedOptions.has(id)) {
      diagnostics.push({
        code: "CONTENT_OPTION_UNASSESSED",
        severity: "warning",
        message: `选项片段 ${id} 没有评判，讲解中将缺少这一项`,
        targetRef: id,
      });
    }
  }
  return { steps, answer };
}

export interface NarrativeSteps {
  steps: Step[];
  answer?: ContentModel["answer"];
  sections?: ContentModel["sections"];
  effectiveFrame: ProblemFrame;
}

/** 非选择题：题干关键条件在前，结论在后；有逐行推导按小问推导，否则沿用逐条理由。 */
export function narrativeSteps(input: {
  knowledge: KnowledgePack;
  source: SourceBundle;
  frame: ProblemFrame;
  derivation?: DerivationBundle;
  diagnostics: Diagnostic[];
}): NarrativeSteps | undefined {
  const { knowledge, diagnostics } = input;
  const spans = input.source.spans ?? [];
  if (!knowledge.conclusion) return undefined;
  const derivationSections = input.derivation?.sections ?? [];
  const claimIds = new Set(knowledge.claims.map((claim) => claim.id));
  const knownClaims = (refs: readonly string[] | undefined, stepId: string): string[] => {
    const unknown = (refs ?? []).filter((ref) => !claimIds.has(ref));
    if (unknown.length > 0) {
      diagnostics.push({
        code: "CONTENT_UNKNOWN_CLAIM_REF",
        severity: "warning",
        message: `步骤 ${stepId} 引用了不存在的主张：${unknown.join(", ")}，已忽略`,
        targetRef: stepId,
      });
    }
    return (refs ?? []).filter((ref) => claimIds.has(ref));
  };

  const reasoning = knowledge.conclusion.explanation ?? [];
  const reasonClaims = knowledge.conclusion.explanationClaimRefs ?? [];
  const baseReasonSteps = reasoning.map((text, index): Step => {
    const id = `step-reason-${index + 1}`;
    return {
      id,
      kind: "reason",
      description: text,
      ...withClaims(knownClaims(reasonClaims[index], id)),
    };
  });
  const body: Step[] =
    derivationSections.length > 0
      ? derivationSections.flatMap((section) =>
          section.steps.map((step, index): Step => {
            const id = `step-${section.id}-${index + 1}`;
            return {
              id,
              kind: "derivation",
              formula: step.latex,
              description: step.say,
              section: section.id,
              ...withClaims(knownClaims(step.claimRefs, id)),
            };
          })
        )
      : (knowledge.explanationUnits?.length
          ? projectExplanationUnits(baseReasonSteps, knowledge.explanationUnits).steps
          : baseReasonSteps
        ).map((step) => {
          const { claimRefs, ...rest } = step;
          const refs = knownClaims(claimRefs, step.id);
          return refs.length > 0 ? { ...rest, claimRefs: refs } : rest;
        });

  // 解答题：题目本身是一个事实步骤（讲解材料即原题），不依赖 LLM 是否给出了题干关键条件。
  const given: Step[] =
    input.frame.intent === "solve" && spans.some((span) => span.kind !== "sentence")
      ? [{ id: "step-given", kind: "given" }]
      : [];
  // 结论由前面的理由 / 推导推出：它的支撑主张就是这些步骤标出的主张之和。
  const bodyClaims = body.flatMap((step) => step.claimRefs ?? []);
  const conclusion = [
    { id: "step-conclusion", kind: "conclusion" as const, description: knowledge.conclusion.answer, ...withClaims(bodyClaims) },
  ];
  const steps = [
    ...given,
    ...assessmentSteps(knowledge.assessments ?? [], spans, diagnostics, knowledge.claims),
    ...body,
    ...conclusion,
  ];

  // 没有逐行推导、题目也没有计算信号却标成 computed：按叙事处理，别让法律 / 历史题触发公式 / 推导版式。
  const question = input.source.request.question?.trim() ?? "";
  const effectiveFrame: ProblemFrame =
    input.frame.contentKind === "computed" && question.length > 0 && !looksLikeComputation(question)
      ? { ...input.frame, contentKind: "narrative" }
      : input.frame;
  return {
    steps,
    answer: knowledge.conclusion,
    ...(derivationSections.length > 0
      ? {
          sections: derivationSections.map((section) => ({ id: section.id, title: section.title })),
          effectiveFrame: { ...input.frame, contentKind: "computed" as const },
        }
      : { effectiveFrame }),
  };
}

/** 存在概念间关系时的事实性知识点步骤；讲不讲、何时讲由 direction 的策略决定。 */
export function relationKnowledgeStep(knowledge: KnowledgePack, conceptIds: ReadonlySet<string>): Step | undefined {
  const linked = knowledge.relations.filter((relation) => conceptIds.has(relation.fromRef) && conceptIds.has(relation.toRef));
  return linked.length > 0
    ? { id: "step-relations", kind: "knowledge", relationRefs: linked.map((relation) => relation.id) }
    : undefined;
}

/** 讲解材料：有步骤引用原文或讲题目本身时，把原文块（题干整段、各选项，不含分句）按原文顺序带给下游。 */
export function materialBlocks(steps: readonly Step[], spans: readonly SourceSpan[]): MaterialBlock[] | undefined {
  const needed = steps.some((step) => step.kind === "given" || (step.refs && step.refs.length > 0));
  if (!needed) return undefined;
  return spans
    .filter((span) => span.kind !== "sentence")
    .map((span) => ({
      id: span.id,
      kind: span.kind === "option" ? ("option" as const) : ("stem" as const),
      ...(span.label ? { label: span.label } : {}),
      text: span.text,
    }));
}

/** 把 knowledge concepts/claims/relations 投影成 ContentModel 的引用字段。 */
export function projectFacts(knowledge: KnowledgePack, withStatus = false): {
  entities: ContentModel["entities"];
  claims: ContentModel["claims"];
  relations: ContentModel["relations"];
} {
  return {
    entities: knowledge.concepts.map((concept) => ({
      id: concept.id,
      kind: "concept",
      label: concept.term,
      ...(concept.definition ? { description: concept.definition } : {}),
    })),
    claims: knowledge.claims.map((claim) => ({
      id: claim.id,
      ...(withStatus ? { verification: claim.verification, confidence: claim.confidence } : {}),
    })),
    relations: knowledge.relations.map((relation) => ({
      id: relation.id,
      kind: toRelationKind(relation.kind),
      ...(relation.fromRef ? { fromRef: relation.fromRef } : {}),
      ...(relation.toRef ? { toRef: relation.toRef } : {}),
    })),
  };
}
