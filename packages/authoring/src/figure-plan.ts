import { z } from "zod";
import {
  ContentModelSchema,
  FigurePlanBundleSchema,
  SourceBundleSchema,
  type ContentModel,
  type Diagnostic,
  type FigurePlanBundle,
  type FigurePlanExample,
  type FigurePlanTask,
  type FigurePortResolver,
  type SourceBundle,
} from "@aniany/contracts";
import { planFigure } from "./figure-planner";
import type { ChatModel } from "@aniany/models";
import { contentHash } from "@aniany/contracts/hash";
import type { PipelineStage } from "@aniany/contracts";
import { runOptionalPlan } from "./optional-plan";

/**
 * figure-plan 阶段（可选的画面计划阶段）：题目 + 内容模型 → FigurePlanBundle。
 *
 * 边界：
 * - 只依赖 figure-plan / models / contracts / pipeline；不依赖 engine / renderer / domain-circuit；
 * - 是否运行取决于装配层是否注入模型（由领域配置决定），不看 LLM 给出的领域名；
 * - 与 scenario 同一套规则（runOptionalPlan）：没有模型 / 没有题目 → 空计划；不合格 → 空计划 + 诊断，阶段不失败。
 */

export interface FigurePlanInput {
  source: SourceBundle;
  contentModel: ContentModel;
}

/** figure-plan 阶段的能力：模型 + 单领域/多领域任务配置。 */
export interface FigurePlanCapabilities {
  model?: ChatModel;
  /** 领域名（由装配层给出，如 circuit）；缺省 generic。 */
  domain?: string;
  examples?: FigurePlanExample[];
  portResolver?: FigurePortResolver;
  /** 领域额外说明（如力学的力的种类/大小约定）；不改通用合同。 */
  extraInstructions?: string;
  /** 多领域任务；提供时忽略上面的单领域配置。 */
  tasks?: FigurePlanTask[];
  maxRepairs?: number;
}

function questionOf(source: SourceBundle, contentModel: ContentModel): string {
  const direct = source.request.question?.trim();
  if (direct) return direct;
  return (contentModel.steps ?? [])
    .map((s) => s.title ?? s.description ?? "")
    .filter((s) => s.length > 0)
    .join("；");
}

export function defineFigurePlanStage(capabilities: FigurePlanCapabilities = {}): PipelineStage<FigurePlanInput, FigurePlanBundle, FigurePlanCapabilities> {
  const { model, domain = "generic", examples, portResolver, extraInstructions, tasks, maxRepairs = 1 } = capabilities;
  const singleTask: FigurePlanTask = {
    domain,
    ...(examples ? { examples } : {}),
    ...(portResolver ? { portResolver } : {}),
    ...(extraInstructions ? { instructions: extraInstructions } : {}),
    maxRepairs,
  };
  const taskList = tasks && tasks.length > 0 ? tasks : [singleTask];

  return {
    id: "figure-plan",
    kind: "model",
    contractVersion: "1",
    implementationVersion: "2",
    dependencies: [
      { stageId: "source", artifactKind: "source-bundle", schemaVersion: "source-bundle/1" },
      { stageId: "content-model", artifactKind: "content-model", schemaVersion: "content-model/1" },
    ],
    input: z.object({ source: SourceBundleSchema, contentModel: ContentModelSchema }),
    output: FigurePlanBundleSchema,
    capabilities,
    cache: { mode: "content", keyParts: [] },
    // 失败由阶段内部降级为空计划（瞬时错误内部重试一次），不交给编排器重试。
    failure: { retryableCodes: [], maxAttempts: 1 },
    artifactKind: "figure-plan-bundle",
    artifactSchemaVersion: "figure-plan-bundle/1",
    cacheExtras: model
      ? () => ({
          provider: model.id,
          model: model.model,
          promptVersion: model.promptVersion,
          // 单领域时保持旧键；多领域时把任务表也算进去。
          ...(tasks && tasks.length > 0
            ? {
                tasks: tasks.map((task) => ({
                  domain: task.domain,
                  capability: task.capability ?? null,
                  examples: task.examples ?? [],
                  instructions: task.instructions ?? null,
                })),
              }
            : { domain, examples: examples ?? [], instructions: extraInstructions ?? null }),
        })
      : undefined,
    bind: (ports) => ({
      source: ports.deps["source"] as SourceBundle,
      contentModel: ports.deps["content-model"] as ContentModel,
    }),

    async execute(ctx, input) {
      const question = questionOf(input.source, input.contentModel);
      const bundleDomain = taskList.length === 1 ? taskList[0]!.domain : "multi";
      const id = `figure-plan-${contentHash({
        question,
        ...(taskList.length === 1
          ? { domain: taskList[0]!.domain, examples: taskList[0]!.examples ?? [] }
          : { tasks: taskList.map((task) => ({ domain: task.domain, examples: task.examples ?? [] })) }),
      }).slice(0, 10)}`;
      const empty = (): FigurePlanBundle => ({ schemaVersion: "figure-plan-bundle/1", id, domain: bundleDomain, plans: [] });

      if (!model || !question) {
        const diagnostic: Diagnostic = {
          code: "FIGURE_PLAN_SKIPPED",
          severity: "info",
          message: !model ? "未注入图规划模型，跳过" : "没有可用于图规划的题目 / 步骤文本",
        };
        return { status: "succeeded", output: { ...empty(), diagnostics: [diagnostic] }, diagnostics: [diagnostic] };
      }

      const plans: FigurePlanBundle["plans"] = [];
      const diagnostics: Diagnostic[] = [];
      for (const task of taskList) {
        const prefix = taskList.length === 1 ? "FIGURE_PLAN" : `FIGURE_PLAN_${task.domain.toUpperCase().replace(/[^A-Z0-9]/g, "_")}`;
        const outcome = await runOptionalPlan<FigurePlanBundle>({
          prefix,
          empty: () => ({ ...empty(), domain: task.domain, plans: [] }),
          attempt: async () => {
            const result = await planFigure(model, {
              question,
              domain: task.domain,
              ...(task.examples ? { examples: task.examples } : {}),
              ...(task.portResolver ? { portResolver: task.portResolver } : {}),
              ...(task.instructions ? { extraInstructions: task.instructions } : {}),
              maxRepairs: task.maxRepairs ?? maxRepairs,
              temperature: 0,
              ...(ctx?.signal ? { signal: ctx?.signal } : {}),
            });
            const errors = result.diagnostics.filter((d) => d.severity === "error" || d.severity === "blocking");
            if (!result.plan || errors.length > 0) {
              throw new Error(errors.map((d) => `${d.code}: ${d.message}`).join("; ") || "图计划未产出");
            }
            return {
              output: {
                ...empty(),
                domain: task.domain,
                plans: [{ plan: result.plan, domain: task.domain, ...(task.capability ? { capability: task.capability } : {}) }],
                diagnostics: result.diagnostics,
              },
              diagnostics: result.diagnostics,
            };
          },
        });
        if (outcome.status !== "succeeded") continue;
        plans.push(...outcome.output.plans);
        diagnostics.push(...outcome.diagnostics);
      }

      return {
        status: "succeeded",
        output: { ...empty(), plans, ...(diagnostics.length > 0 ? { diagnostics } : {}) },
        diagnostics,
      };
    },
  };
}
