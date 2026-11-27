import type { Assessment, Claim, ContentModel, Diagnostic, KnowledgePack, KnowledgePlot, SourceSpan, Step } from "@aniany/contracts";
import { resolveQuote, toBlockAnchor } from "./anchor";

/** 两个原文片段在同一段原文里、且一个包含另一个（如题干与其中一句、选项与它自己）。 */
function nested(a: SourceSpan, b: SourceSpan): boolean {
  const sameOrigin =
    a.origin.kind === b.origin.kind &&
    a.origin.readingRef === b.origin.readingRef &&
    a.origin.blockIndex === b.origin.blockIndex;
  return sameOrigin && ((a.start <= b.start && b.end <= a.end) || (b.start <= a.start && a.end <= b.end));
}

/** 证据落在某个片段上的主张：评判这个片段的步骤由它们支撑。 */
export function claimsOnSpan(claims: Claim[], spans: SourceSpan[], spanId: string): string[] {
  const target = spans.find((span) => span.id === spanId);
  if (!target) return [];
  const byId = new Map(spans.map((span) => [span.id, span]));
  return claims
    .filter((claim) => claim.evidenceRefs.some((ref) => ref === spanId || (byId.has(ref) && nested(byId.get(ref)!, target))))
    .map((claim) => claim.id);
}

export const withClaims = (ids: string[]) => (ids.length > 0 ? { claimRefs: [...new Set(ids)] } : {});

export function assessmentSteps(
  assessments: Assessment[],
  spans: SourceSpan[],
  diagnostics: Diagnostic[],
  claims: Claim[] = []
): Step[] {
  const order = new Map(spans.map((span, index) => [span.id, index]));
  const sorted = [...assessments].sort((a, b) => (order.get(a.spanId) ?? 0) - (order.get(b.spanId) ?? 0));
  const used = new Map<string, number>();
  return sorted.map((assessment) => {
    const span = spans.find((s) => s.id === assessment.spanId);
    const count = (used.get(assessment.spanId) ?? 0) + 1;
    used.set(assessment.spanId, count);
    const resolved = resolveQuote(spans, {
      spanId: assessment.spanId,
      ...(assessment.quote ? { quote: assessment.quote } : {}),
    });
    diagnostics.push(...resolved.diagnostics);
    const isOption = span?.kind === "option" && span.label;
    return {
      id: count === 1 ? `step-${assessment.spanId}` : `step-${assessment.spanId}-${count}`,
      kind: "assessment" as const,
      description: assessment.reason,
      verdict: assessment.verdict,
      ...(isOption ? { subject: span!.label! } : {}),
      ...(resolved.anchor ? { refs: [toBlockAnchor(spans, resolved.anchor)] } : {}),
      ...withClaims(claimsOnSpan(claims, spans, assessment.spanId)),
    };
  });
}

/**
 * knowledge 的坐标事实只有粗粒度挂载点（conclusion / last），
 * 内容步骤生成后再解析成 stepRef：facts 属于 content-model，绑定由知道 step id 的这一层做。
 */
export function attachGeometry(facts: KnowledgePack["geometry"], steps: Step[]): ContentModel["geometry"] {
  if (!facts || facts.length === 0 || steps.length === 0) return undefined;
  const targetOf = (attach: "conclusion" | "last" | undefined): string | undefined =>
    attach === "last" ? steps.at(-1)?.id : (steps.find((step) => step.kind === "conclusion") ?? steps.at(-1))?.id;
  const mapped = facts.flatMap((fact, index) => {
    const target = targetOf(fact.attach);
    if (!target) return [];
    const { attach: _attach, ...shape } = fact;
    return [{ ...shape, id: `geometry-${index + 1}`, stepRef: target }];
  });
  return mapped.length > 0 ? mapped : undefined;
}

export function attachPlots(
  plots: KnowledgePack["plots"],
  steps: Step[],
  diagnostics: Diagnostic[] = []
): ContentModel["plots"] {
  if (!plots || plots.length === 0 || steps.length === 0) return undefined;
  const targetOf = (plot: KnowledgePlot): string | undefined => {
    if (plot.spanId) {
      const byId = steps.find((step) => step.id === `step-${plot.spanId}`);
      const byRef = steps.find((step) => step.refs?.some((ref) => ref.spanId === plot.spanId));
      if (byId || byRef) return (byId ?? byRef)!.id;
      diagnostics.push({
        code: "PLOT_UNKNOWN_SPAN",
        severity: "warning",
        message: `坐标事实引用了不存在的步骤片段 ${plot.spanId}，改挂到结论`,
        targetRef: plot.spanId,
      });
    }
    return plot.attach === "last"
      ? steps.at(-1)?.id
      : (steps.find((step) => step.kind === "conclusion") ?? steps.at(-1))?.id;
  };
  const mapped = plots.flatMap((plot, index) => {
    const target = targetOf(plot);
    if (!target) return [];
    const { attach: _attach, spanId: _spanId, ...facts } = plot;
    return [{ ...facts, id: `plot-${index + 1}`, stepRef: target }];
  });
  return mapped.length > 0 ? mapped : undefined;
}
