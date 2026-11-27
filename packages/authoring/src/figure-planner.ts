import {
  FigurePlanSchema,
  type Diagnostic,
  type FigureArchetype,
  type FigureGraph,
  type FigureLayoutIntent,
  type FigurePlan,
  type FigurePlanExample,
} from "@aniany/contracts";
import { normalizeFigurePlan, type NormalizeOptions } from "@aniany/figures";
import {
  ModelContractError,
  parseStructured,
  type ChatModel,
} from "@aniany/models";

/**
 * 题目 → FigurePlan（LLM 规划）。
 *
 * 只依赖模型能力接口（ChatModel），不依赖任何 provider SDK：
 * - AI SDK / OpenAI-compatible / 脚本化 / 录制回放 都由 @aniany/models 注入；
 * - 输出必须过 FigurePlanSchema + normalize；失败做有界 repair；
 * - 不产出坐标，不画图。
 */

export interface FigurePlanRequest {
  question: string;
  domain: string;
  archetype?: FigureArchetype;
  layout?: FigureLayoutIntent;
  examples?: FigurePlanExample[];
  extraInstructions?: string;
  portResolver?: NormalizeOptions["portResolver"];
  /** 取消信号；由 stage 从 StageContext 透传。 */
  signal?: AbortSignal;
  /** 失败后的额外 repair 次数（默认 1，即最多 2 次调用）。 */
  maxRepairs?: number;
  temperature?: number;
}

export interface FigurePlanResult {
  plan?: FigurePlan;
  graph?: FigureGraph;
  diagnostics: Diagnostic[];
  attempts: number;
  raw?: string;
}

const BASE_SYSTEM = [
  "You are a diagram planner for an educational animation system.",
  "Return ONLY a JSON object matching FigurePlan schemaVersion figure-plan/1.",
  "",
  "Rules:",
  "- Do NOT output coordinates (no x/y/at/positions). Layout is computed later.",
  "- Every entity has a stable id; relations reference entity ids and optional port names.",
  "- Use archetype 'schematic' for circuit/mechanics/flow/relationship diagrams.",
  "- style values must be theme token strings (e.g. 'accent.primary'), never raw colors.",
  "- Keep it small: 3-20 entities.",
  "- No HTML, SVG, CSS, JavaScript, or explanatory prose.",
].join("\n");

function exampleBlock(examples: FigurePlanExample[] | undefined): string {
  const list = (examples ?? []).slice(0, 3);
  if (list.length === 0) return "";
  return [
    "Examples (question → FigurePlan JSON):",
    ...list.map((e) => `Q: ${e.question}\nA: ${JSON.stringify(e.plan)}`),
  ].join("\n\n");
}

export function buildFigurePlanPrompt(request: FigurePlanRequest): { system: string; user: string } {
  const system = request.extraInstructions ? `${BASE_SYSTEM}\n\nDomain instructions:\n${request.extraInstructions}` : BASE_SYSTEM;
  const user = [
    `Domain: ${request.domain}`,
    `Archetype: ${request.archetype ?? "schematic"}`,
    `Question: ${request.question}`,
    request.layout ? `Layout hints: ${JSON.stringify(request.layout)}` : "",
    exampleBlock(request.examples),
    "Return the FigurePlan JSON.",
  ]
    .filter((part) => part.length > 0)
    .join("\n\n");
  return { system, user };
}

function repairUser(request: FigurePlanRequest, previous: string, issues: Diagnostic[]): string {
  return [
    buildFigurePlanPrompt(request).user,
    "The previous output was invalid.",
    previous ? `Previous output:\n${previous.slice(0, 4000)}` : "",
    "Fix these issues and return a corrected FigurePlan JSON:",
    ...issues.map((d) => `- [${d.code}] ${d.message}${d.targetRef ? ` (target: ${d.targetRef})` : ""}`),
  ]
    .filter((part) => part.length > 0)
    .join("\n\n");
}

function parsePlan(result: { parsed?: unknown; text: string }): unknown {
  if (result.parsed !== undefined) return result.parsed;
  return parseStructured(result.text, FigurePlanSchema as unknown as { parse(input: unknown): unknown });
}

/**
 * 多次调用模型：首轮 + 有界 repair。
 * 只捕获 MODEL_CONTRACT（schema/JSON 不合格）用于 repair；transient 错误向上抛。
 */
export async function planFigure(model: ChatModel, request: FigurePlanRequest): Promise<FigurePlanResult> {
  const maxRepairs = Math.max(0, request.maxRepairs ?? 1);
  const maxAttempts = maxRepairs + 1;
  const prompt = buildFigurePlanPrompt(request);
  let lastDiagnostics: Diagnostic[] = [];
  let lastPlan: FigurePlan | undefined;
  let lastGraph: FigureGraph | undefined;
  let lastRaw: string | undefined;
  let user = prompt.user;

  for (let attempt = 1; attempt <= maxAttempts; attempt++) {
    let result: Awaited<ReturnType<ChatModel["generate"]>>;
    try {
      result = await model.generate({
        system: prompt.system,
        user,
        schema: FigurePlanSchema as unknown as { parse(input: unknown): unknown },
        ...(request.temperature !== undefined ? { temperature: request.temperature } : {}),
        ...(request.signal ? { signal: request.signal } : {}),
      });
    } catch (err) {
      if (err instanceof ModelContractError) {
        lastDiagnostics = [{ code: "FIGURE_INVALID_PLAN", severity: "error", message: err.message }];
        if (attempt < maxAttempts) {
          user = repairUser(request, "", lastDiagnostics);
          continue;
        }
        return { diagnostics: lastDiagnostics, attempts: attempt };
      }
      throw err;
    }

    lastRaw = result.text;
    let parsed: unknown;
    try {
      parsed = parsePlan(result);
    } catch (err) {
      lastDiagnostics = [{ code: "FIGURE_INVALID_PLAN", severity: "error", message: err instanceof Error ? err.message : String(err) }];
      if (attempt < maxAttempts) {
        user = repairUser(request, result.text, lastDiagnostics);
        continue;
      }
      return { diagnostics: lastDiagnostics, attempts: attempt, raw: lastRaw };
    }

    lastPlan = parsed as FigurePlan;
    // 这里的 normalize 只用于判断本轮输出是否合格、生成 repair 诊断。
    // 领域包（如 circuit）可能先按学科过滤实体再 normalize，两次输入不同。
    const normalized = normalizeFigurePlan(parsed, { portResolver: request.portResolver });
    lastDiagnostics = normalized.diagnostics;
    lastGraph = normalized.graph;

    if (!normalized.diagnostics.some((d) => d.severity === "error" || d.severity === "blocking")) {
      return { plan: lastPlan, ...(lastGraph ? { graph: lastGraph } : {}), diagnostics: normalized.diagnostics, attempts: attempt, ...(lastRaw ? { raw: lastRaw } : {}) };
    }

    if (attempt < maxAttempts) {
      user = repairUser(request, result.text, normalized.diagnostics);
    }
  }

  return {
    ...(lastPlan ? { plan: lastPlan } : {}),
    ...(lastGraph ? { graph: lastGraph } : {}),
    diagnostics: lastDiagnostics,
    attempts: maxAttempts,
    ...(lastRaw ? { raw: lastRaw } : {}),
  };
}
