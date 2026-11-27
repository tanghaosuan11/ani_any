import { z } from "zod";
import {
  DerivationBundleSchema,
  KnowledgePackSchema,
  SourceBundleSchema,
  type DerivationBundle,
  type DerivationSection,
  type Diagnostic,
  type DomainPack,
  type KnowledgePack,
  type SourceBundle,
} from "@aniany/contracts";
import { definePrompt, type ChatModel } from "@aniany/models";
import { contentHash } from "@aniany/contracts/hash";
import type { PipelineStage } from "@aniany/contracts";
import { runOptionalPlan } from "./optional-plan";
import { generateDraft } from "./model-call";
import { looksLikeComputation } from "./question-signals";

/**
 * derivation 阶段（可选增强）：解答题按小问逐行推导（一步一个公式 + 一句讲道理的口语说明）。
 *
 * 读题目与 knowledge 已给出的解答，只做「整理成逐行推导」，不重新解题；产物是内容事实，由 content-model 消费。
 * - 适用范围：intent=solve、有解答、且不是选择题（选择题逐项评判已足够）；
 * - 与画面计划阶段同一套降级规则（runOptionalPlan）：没有模型 / 失败 / 不合格 → 空推导 + 诊断，阶段不失败。
 */

export interface DerivationInput {
  source: SourceBundle;
  knowledge: KnowledgePack;
}

export interface DerivationCapabilities {
  /** 缺省 = 不生成（空推导）。 */
  model?: ChatModel;
  /** 求解器（与 content-model 注入的是同一份）：解得出的题由求解器给出步骤，不调用模型推导。 */
  solvers?: readonly DomainPack[];
}

const DraftSchema = z.object({
  sections: z.array(
    z.object({
      title: z.string(),
      steps: z.array(z.object({ latex: z.string(), say: z.string(), claimRefs: z.array(z.string()).optional() })),
    })
  ),
});
type DerivationDraft = z.infer<typeof DraftSchema>;

const DERIVATION_PROMPT = definePrompt(
  "derivation.extract",
  [
    "你是解答题的推导整理者：根据题目和已给出的解答，把解题过程整理成按小问分组的逐行推导，供板书逐行演示。",
    "- sections：题目的每个小问一组（只有一问就一组），按题目顺序；title 用 2~8 个字概括这一问求什么（如「平衡位置」），不要写「第一问」。",
    "- steps：每组 2~6 步，后一步由前一步推出；",
    "  latex：这一步的一行公式（LaTeX，不带 $，不写中文）；一行只写一个关系式（最多一个等号），",
    "  不要把两个式子并排写在同一行（不用 \\quad、\\qquad、逗号并列），连等或分情况的结果请拆成多步；",
    "  say：一句口语说明，讲这一步为什么这么做、得出什么，可以说物理量的名称（如「角速度」），",
    "  但不要念公式，不要出现等号、上下标、分式、反斜杠等公式符号。",
    "  claimRefs（可选）：这一步依据的主张 id（只能取自输入的 claims），没有就省略，不要编造。",
    "- 结论必须与给定解答一致，不要引入解答里没有的新结论；拿不准的步骤宁可不写。",
    "只输出 JSON，不要多余文字。",
  ].join("\n"),
  "{input}"
);

/** 口语说明里出现这些符号，说明把公式念进了旁白。 */
const FORMULA_MARKS = /[\\=^_{}]/;

/** 一行里并排了多个式子：顶层（不在花括号里）两个以上等号，或用 \quad / \qquad 隔开。板书一行只该有一个关系式。 */
export function hasMultipleRelations(latex: string): boolean {
  if (/\\q?quad/.test(latex)) return true;
  let depth = 0;
  let equals = 0;
  for (const ch of latex) {
    if (ch === "{") depth++;
    else if (ch === "}") depth = Math.max(0, depth - 1);
    else if (ch === "=" && depth === 0) equals++;
  }
  return equals > 1;
}

/** 草稿 → 合同：去掉 $、丢弃空步骤与空小问，口语说明含公式符号记警告（保留，由人复核）。 */
export function normalizeDerivation(draft: DerivationDraft): { sections: DerivationSection[]; diagnostics: Diagnostic[] } {
  const diagnostics: Diagnostic[] = [];
  const sections: DerivationSection[] = [];
  draft.sections.forEach((raw, i) => {
    const id = `sec-${i + 1}`;
    const steps = raw.steps
      .map((step) => ({
        latex: step.latex.trim().replace(/^\$+|\$+$/g, "").trim(),
        say: step.say.trim(),
        ...(step.claimRefs && step.claimRefs.length > 0 ? { claimRefs: step.claimRefs } : {}),
      }))
      .filter((step, j) => {
        if (step.latex && step.say) return true;
        diagnostics.push({ code: "DERIVATION_STEP_DROPPED", severity: "warning", message: `${id} 第 ${j + 1} 步缺公式或说明，已丢弃`, targetRef: id });
        return false;
      });
    steps.forEach((step, j) => {
      if (FORMULA_MARKS.test(step.say)) {
        diagnostics.push({ code: "DERIVATION_SAY_FORMULA", severity: "warning", message: `${id} 第 ${j + 1} 步的口语说明含公式符号：${step.say}`, targetRef: id });
      }
      if (hasMultipleRelations(step.latex)) {
        diagnostics.push({ code: "DERIVATION_LINE_MULTI", severity: "warning", message: `${id} 第 ${j + 1} 步一行并排了多个式子（板书会过长）：${step.latex}`, targetRef: id });
      }
    });
    if (steps.length === 0) {
      diagnostics.push({ code: "DERIVATION_SECTION_DROPPED", severity: "warning", message: `小问「${raw.title}」没有可用步骤，已丢弃`, targetRef: id });
      return;
    }
    sections.push({ id, title: raw.title.trim(), steps });
  });
  return { sections, diagnostics };
}

/** 不需要推导的原因；undefined = 需要。 */
function skipReason(model: ChatModel | undefined, source: SourceBundle, knowledge: KnowledgePack, solvers: readonly DomainPack[]): string | undefined {
  if (!model) return "未注入模型，跳过推导生成";
  const question = source.request.question ?? "";
  if (solvers.some((pack) => (pack.semantic?.solve(question).steps?.length ?? 0) > 0)) return "求解器能解出确定性步骤，跳过模型推导";
  if (knowledge.frame.intent !== "solve") return "不是解答题，跳过推导生成";
  if (!looksLikeComputation(question)) return "题目没有计算 / 推导信号，跳过模型推导";
  if (!knowledge.conclusion) return "没有解答，跳过推导生成";
  if ((source.spans ?? []).some((span) => span.kind === "option")) return "选择题由逐项评判讲解，跳过推导生成";
  return undefined;
}

export function defineDerivationStage(capabilities: DerivationCapabilities = {}): PipelineStage<DerivationInput, DerivationBundle, DerivationCapabilities> {
  const { model } = capabilities;
  const solvers = capabilities.solvers ?? [];

  return {
    id: "derivation",
    kind: "model",
    contractVersion: "1",
    implementationVersion: "5",
    dependencies: [
      { stageId: "source", artifactKind: "source-bundle", schemaVersion: "source-bundle/1" },
      { stageId: "knowledge", artifactKind: "knowledge-pack", schemaVersion: "knowledge-pack/1" },
    ],
    input: z.object({ source: SourceBundleSchema, knowledge: KnowledgePackSchema }),
    output: DerivationBundleSchema,
    capabilities,
    cache: { mode: "content", keyParts: [] },
    // 失败由阶段内部降级为空推导，不交给编排器重试。
    failure: { retryableCodes: [], maxAttempts: 1 },
    artifactKind: "derivation-bundle",
    artifactSchemaVersion: "derivation-bundle/1",
    cacheExtras: model ? () => ({ provider: model.id, model: model.model, promptVersion: DERIVATION_PROMPT.version }) : undefined,
    bind: (ports) => ({ source: ports.deps["source"] as SourceBundle, knowledge: ports.deps["knowledge"] as KnowledgePack }),

    async execute(ctx, input) {
      const { source, knowledge } = input;
      const id = `db-${contentHash({ source: source.id, knowledge: knowledge.id }).slice(0, 10)}`;
      const empty = (): DerivationBundle => ({ schemaVersion: "derivation-bundle/1", id, sections: [] });
      const skip = skipReason(model, source, knowledge, solvers);
      return runOptionalPlan({
        prefix: "DERIVATION",
        empty,
        ...(skip ? { skip } : {}),
        attempt: async () => {
          const { system, user } = DERIVATION_PROMPT.render({
            input: JSON.stringify({
              question: source.request.question ?? "",
              answer: knowledge.conclusion!.answer,
              explanation: knowledge.conclusion!.explanation ?? [],
              claims: knowledge.claims.map((claim) => ({ id: claim.id, text: claim.text })),
            }),
          });
          const draft = await generateDraft<DerivationDraft>({
            model: model!,
            system,
            user,
            schema: DraftSchema,
            temperature: 0,
            ...(ctx?.signal ? { signal: ctx.signal } : {}),
          });
          const { sections, diagnostics } = normalizeDerivation(draft);
          if (sections.length === 0) throw new Error("模型没有给出可用的推导步骤");
          return { output: { ...empty(), sections, ...(diagnostics.length > 0 ? { diagnostics } : {}) }, diagnostics };
        },
      });
    },
  };
}
