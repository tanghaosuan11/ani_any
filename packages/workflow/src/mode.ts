import type { Presentation, RunRequest, RunMode } from "@aniany/contracts";

export type ResolvedPresentation = Exclude<Presentation, "auto">;

/** 缺省 mode / presentation；不改阶段行为，只给装配层选 workflow。 */
export function resolveMode(request: Pick<RunRequest, "mode" | "document">): RunMode {
  return request.mode ?? (request.document ? "summarize" : "lesson");
}

export function resolvePresentation(
  request: Pick<RunRequest, "mode" | "presentation" | "document" | "question">
): ResolvedPresentation {
  const mode = resolveMode(request);
  if (request.presentation && request.presentation !== "auto") return request.presentation;
  if (request.presentation === "auto") return autoPresentation(request, mode);
  return mode === "answer" || mode === "summarize" ? "text" : "visual";
}

/** auto 是装配层策略：只做确定性规则，不把媒介选择塞进模型阶段。 */
function autoPresentation(
  request: Pick<RunRequest, "mode" | "document" | "question">,
  mode: RunMode
): ResolvedPresentation {
  const text = `${request.question ?? ""}\n${request.document?.title ?? ""}`;
  if (/(只给答案|直接给答案|不要动画|文字回答|简短回答|只讲结果)/.test(text)) return "text";
  if (/(动画|演示|画出来|画个图|一步步|可视化|讲解)/.test(text)) return "visual";
  return mode === "answer" || mode === "summarize" || mode === "solve" ? "text" : "visual";
}

/** 纯文本的 answer / summarize / solve 走 answer workflow；mixed 仍交给 lesson。 */
export function usesAnswerWorkflow(
  request: Pick<RunRequest, "mode" | "presentation" | "document" | "question">
): boolean {
  const mode = resolveMode(request);
  return resolvePresentation(request) === "text" && (mode === "answer" || mode === "summarize" || mode === "solve");
}
