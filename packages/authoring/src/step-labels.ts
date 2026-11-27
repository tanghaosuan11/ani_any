import type { Step } from "@aniany/contracts";

/** 步骤短名：优先求解器给的 title / subject；否则取描述里的短前导（如「准备：…」→「准备」）。 */
export const STEP_LABEL_MIN = 2;
export const STEP_LABEL_MAX = 16;

export function stepLabel(step: Step): string | undefined {
  const named = (step.subject ?? step.title ?? "").trim();
  if (named.length >= STEP_LABEL_MIN && named.length <= STEP_LABEL_MAX) return named;
  const raw = (step.description ?? step.title ?? "").trim();
  if (!raw) return undefined;
  const withoutNumbering = raw.replace(/^(?:第[一二三四五六七八九十百\d]+步|\d+[.、)）])\s*[：:、.]?\s*/, "").trim();
  const text = withoutNumbering || raw;
  const colon = text.search(/[：:]/);
  if (colon >= STEP_LABEL_MIN && colon <= STEP_LABEL_MAX) return text.slice(0, colon).trim();
  const clause = text.split(/[，,；;。！!？?]/)[0]!.trim();
  if (clause.length >= STEP_LABEL_MIN && clause.length <= STEP_LABEL_MAX) return clause;
  if (text.length >= STEP_LABEL_MIN && text.length <= STEP_LABEL_MAX) return text;
  return undefined;
}
