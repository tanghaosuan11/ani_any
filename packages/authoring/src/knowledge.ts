import { z } from "zod";
import {
  AssessmentSchema,
  KnowledgeGeometrySchema,
  KnowledgePackSchema,
  KnowledgePlotSchema,
  ProblemFrameSchema,
  RelationKindSchema,
  SourceBundleSchema,
  type Diagnostic,
  type KnowledgePack,
  type SourceBundle,
} from "@aniany/contracts";
import { definePrompt, type ChatModel } from "@aniany/models";
import { contentHash } from "@aniany/contracts/hash";
import type { PipelineStage } from "@aniany/contracts";
import { runModelExtraction } from "./model-stage";
import {
  buildExplanationUnitsPrompt,
  EXPLANATION_UNITS_STRICT_PROMPT_VERSION,
  draftRefCoverage,
  ExplanationUnitsFileSchema,
  explanationUnitsPromptInput,
  validateExplanationUnits,
} from "./explanation-units";

/**
 * knowledge 阶段：概念 / claim / 关系 / 不确定性 + 问题意图。
 * 能力：chat。kind：model。D4：unverified 不得写成确定事实。
 */

/** LLM 抽取的结构化合同（不含顶层 id，id 由阶段确定性生成）。 */
const KnowledgeExtractionSchema = z.object({
  conclusion: z
    .object({
      answer: z.string(),
      explanation: z.array(z.string()).optional(),
      explanationClaimRefs: z.array(z.array(z.string())).optional(),
      confidence: z.enum(["high", "medium", "low"]).optional(),
    })
    .optional(),
  concepts: z.array(
    z.object({
      id: z.string(),
      term: z.string(),
      definition: z.string().optional(),
      aliases: z.array(z.string()).optional(),
    })
  ),
  claims: z.array(
    z.object({
      id: z.string(),
      text: z.string(),
      evidenceRefs: z.array(z.string()),
      confidence: z.enum(["high", "medium", "low"]),
      verification: z.enum(["verified", "unverified", "conflicting", "assumption"]),
      modality: z.enum(["text", "image", "computed"]),
    })
  ),
  relations: z.array(
    z.object({
      id: z.string(),
      // 模型给出枚举外的值时按 other 收下，不为一个样式字段触发重试。
      kind: RelationKindSchema.catch("other"),
      fromRef: z.string(),
      toRef: z.string(),
    })
  ),
  uncertainties: z.array(
    z.object({
      id: z.string(),
      note: z.string(),
      severity: z.enum(["info", "warning", "blocking"]),
    })
  ),
  // 能力 id 由导演按能力快照决定，模型不填（避免编造的能力 id）。
  frame: ProblemFrameSchema.omit({ requiredCapabilities: true }),
  assessments: z.array(z.unknown()).optional(),
  // 坐标类事实（数轴区间 / 点）；只给事实，不给坐标或画法。
  plots: z.array(z.unknown()).optional(),
  // 几何图形事实（点 / 线段 / 多边形 / 圆）；只给事实，不给坐标或画法。
  geometry: z.array(z.unknown()).optional(),
});

type KnowledgeExtraction = z.infer<typeof KnowledgeExtractionSchema>;

export interface KnowledgeInput {
  source: SourceBundle;
}

export interface KnowledgeCapabilities {
  chat: ChatModel;
  /** 选择题抽取用快模型；缺省同 chat。 */
  fastChat?: ChatModel;
  /** 实验：在 conclusion.explanation 之后再生成有序 explanationUnits；缺省关闭。 */
  explanationUnits?: boolean;
}

const KeyConditionExtractionSchema = z.object({
  assessment: AssessmentSchema.nullable().optional(),
  plot: KnowledgePlotSchema.nullable().optional(),
});

const GeometryExtractionSchema = z.object({ geometry: KnowledgeGeometrySchema.nullable().optional() });

const GEOMETRY_PROMPT = definePrompt(
  "knowledge.geometry",
  [
    "你是几何图形提取器。只根据题目原文提取可画的几何事实，不求解、不编造未知边长或角度。",
    "只输出 JSON：{ \"geometry\": { ... } } 或 { \"geometry\": null }。",
    "geometry 的字段：attach（缺省 conclusion）、viewBox（如 {\"width\":420,\"height\":300}）、points（id/x/y/label?）、segments（from/to/label?/dashed?）、polygons（points/fill?）、circles（center/radius）、labels（text/x/y）。",
    "坐标只表示相对位置，不需要精确；points 的 id 用 A/B/C 这类短名，segments 的端点必须引用这些 id。",
    "没有几何图形、题目信息不足或无法确定关系时输出 null。只输出 JSON。",
  ].join("\n"),
  "{input}"
);

const KEY_CONDITION_PROMPT = definePrompt(
  "knowledge.key-condition",
  [
    "你是关键条件提取器。题目已经有解答；只找决定答案成立与否、需要先判断的那个条件。",
    "如果关键条件是“两个明确数值的比较”（如停车时间 5 s 与题给 6 s），输出一条 verdict=key 的 assessment，并给一个挂在同一片段的数轴 plots：",
    "- assessment.spanId 指向题干中包含该条件的分句 id（来自输入 spans）；quote 逐字摘录该分句中最能说明条件的一小段；reason 用一句话说明它为什么决定答案。",
    "- plot.kind=numberline；points 写这两个数值，label 写短标注（如「停车」「题给」）；min/max 包住两端；spanId 与 assessment.spanId 相同；plot.label 写对比主题。",
    "只画题干或解答中明确出现的数值，不推算新数；没有这种关键条件时输出 {\"assessment\":null,\"plot\":null}。",
    "只输出 JSON，不要多余文字。",
  ].join("\n"),
  "{input}"
);

const KNOWLEDGE_PROMPT = definePrompt(
  "knowledge.extract",
  [
    "你是内容理解与知识抽取器，同时负责把题目解答到可教学的程度。",
    "输入可能是问题、题目或文档；mode 表示用户想要的结果。",
    "mode=answer：直接给出结论和必要理由；mode=summarize：总结主题、关键观点、证据和结论；mode=solve：解题；mode=explain/lesson：讲解。",
    "mode=summarize 时不要写解题步骤，conclusion.answer 写 3~6 句总结，explanation 写 3~6 条要点。",
    "没有工具，不能获取实时信息（当前时间、天气、股价、赛程、新闻、价格等）。遇到这类问题必须明确说明无法获取实时数据，不要编造；可以补充静态背景知识。",
    "从用户输入中抽取：概念、主张（claim）、关系、不确定性，并判断问题意图（frame）。",
    "若内容涉及概念之间的因果、转化、流程、包含、对比等关系，请抽取为 relations，",
    "  且 fromRef/toRef 优先指向 concepts 的 id（下游据此生成关系图）；不要编造关系，不确定就不写。",
    "  relations.kind 只能取：causes（导致 / 决定）、transforms（转化为）、sequence（先后 / 流程下一步）、",
    "  contains（包含 / 组成）、depends（依赖 / 需要 / 由…推出）、contrasts（对比 / 区别）、other（都不合适）。",
    "如果问题可以作答（选择题/判断题/计算题/简答题），必须给出 conclusion：",
    "- answer：最终答案。选择题只写选项字母 + 一句话结论，不要复述题干。",
    "- explanation：2~5 条逐步理由，优先写依据（法律条文/公式/定义）和排除错误选项的关键点。",
    "- explanationClaimRefs：与 explanation 一一对应，第 i 项列出第 i 条理由所依据的 claims 的 id（没有对应主张就给空数组）；",
    "  只能引用本次输出的 claims 里的 id，不要编造。",
    "- confidence：high/medium/low；不确定时标 low，不得编造。",
    "- 如果最终答案包含多个可分别作答的量（如方程组的 x 和 y、分别求两个量），额外给 parts：",
    '  [{"label":"x","answer":"2"},{"label":"y","answer":"3"}]；label 写量名，answer 只写该量的值，不要带单位说明；answer 仍写整句结论。',
    "- 只有一个答案时不要输出 parts。",
    "若输入提供了 spans（原文片段，每段有 id），还需要：",
    "- claims.evidenceRefs 填写支撑该主张的片段 id；",
    "- assessments：对每个选项片段（kind=option）各给一条，verdict 为 correct 或 incorrect；",
    "  题干中决定答案的关键条件必须给至少一条 verdict=key 的条目（spanId 指向体现该条件的分句），不要只把它写进理由；",
    "  quote 必须逐字摘自该片段原文（不改字、不增删标点），只摘最能说明判定的几个字到一句话；",
    "  reason 用一句话说明依据（法条 / 定义 / 推理），不要复述原文。",
    "- 没有 spans 时不要输出 assessments。",
    "如果题目需要画数轴区间/点、关键条件里有明确的数值对比（如「停车时间 5 s 短于题给 6 s」），或明确要求画 y=f(x) 的函数图像，可以输出 plots（最多 1 个，没有把握就不要输出）：",
    "- attach 缺省 conclusion（画在结论步骤上），没有结论时用 last；label 写结论或对比主题，不要编造。",
    "- 要画在题干某条关键条件的评判步骤上时，spanId 填该片段 id（来自输入 spans），优先于 attach。",
    "- 数轴：kind=numberline；intervals（from/to 数字，缺一端表示无界；fromClosed/toClosed 表示端点是否包含），points（value 数字，label 可写短标注），min/max 可选；数值对比只画题目明确给出的数，不推算新数。",
    "- 关键条件在比较两个数值时（如「停车时间 5 s 短于题给 6 s」），优先用数轴把这两个数画出来，挂在同一条 key 评判的 spanId 上；不要另写文字说明。",
    "- 直角坐标系：kind=cartesian；curves 可用 polynomial（系数升幂 a0+a1x+…）、rational（numerator/denominator 系数升幂）、points、trig（fn 取 sin/cos/tan，amplitude/frequency/phase/offset 可选）或 log（base 缺省 10，coefficient/offset 可选）；xMin/xMax/yMin/yMax/xStep/yStep 可选。",
    "- 一次 / 二次函数用 polynomial；反比例函数用 rational；三角函数用 trig；对数函数用 log；普通方程、统计图不要输出 plots。",
    "- 不要输出坐标、像素、刻度、采样点或画法。",
    "如果题目是几何图形题（三角形、圆、多边形、角、边长），应输出 geometry（最多 1 个）；只画题干能确定的点线关系，缺少的数据留空，不要编造：",
    "- attach 缺省 conclusion（画在结论步骤上），没有结论时用 last。",
    "- viewBox：逻辑坐标系宽高（如 420×300），y 向上；points：{id,x,y,label?}；segments：{from,to,label?,dashed?}，from/to 指向 point id；",
    "- polygons：{points:[point id...],fill?}；circles：{center: point id,radius}；labels：{text,x,y}。",
    "- 只画题目给出的图形关系，不要编造未知边长、角度或辅助线；不要输出像素、颜色或画法。",
    "只输出 JSON，不要多余文字。",
    "不确定的事实必须标记 verification='unverified' 或放入 uncertainties，不得编造为确定结论。",
  ].join("\n"),
  "{input}"
);

export function defineKnowledgeStage(capabilities: KnowledgeCapabilities): PipelineStage<KnowledgeInput, KnowledgePack, KnowledgeCapabilities> {
  const { chat } = capabilities;

  return {
    id: "knowledge",
    kind: "model",
    contractVersion: "1",
    implementationVersion: "17",
    dependencies: [{ stageId: "source", artifactKind: "source-bundle", schemaVersion: "source-bundle/1" }],
    input: z.object({ source: SourceBundleSchema }),
    output: KnowledgePackSchema,
    capabilities,
    cache: { mode: "never", keyParts: [] },
    failure: { retryableCodes: ["MODEL_TRANSIENT"], maxAttempts: 2, repair: "bounded" },
    artifactKind: "knowledge-pack",
    artifactSchemaVersion: "knowledge-pack/1",
    cacheExtras: () => ({
      provider: chat.id,
      model: chat.model,
      promptVersion: KNOWLEDGE_PROMPT.version,
      ...(capabilities.explanationUnits ? { explanationUnits: EXPLANATION_UNITS_STRICT_PROMPT_VERSION } : {}),
    }),
    bind: (ports) => ({ source: ports.deps["source"] as SourceBundle }),

    async execute(ctx, input) {
      const document = input.source.request.document;
      const question = input.source.request.question ?? document?.title ?? "请总结这份文档";
      const mode = input.source.request.mode;
      const spans = input.source.spans ?? [];
      const hasOptionSpans = spans.some((span) => span.kind === "option");
      const activeChat = capabilities.fastChat && hasOptionSpans ? capabilities.fastChat : chat;
      const { system, user } = KNOWLEDGE_PROMPT.render({
        input: JSON.stringify({
          question,
          mode: mode ?? null,
          ...(document
            ? { document: { id: document.id, title: document.title ?? null, format: document.format } }
            : {}),
          readings: input.source.readings,
          ...(spans.length > 0
            ? { spans: spans.map((s) => ({ id: s.id, kind: s.kind, ...(s.label ? { label: s.label } : {}), text: s.text })) }
            : {}),
        }),
      });

      const result = await runModelExtraction(activeChat, system, user, KnowledgeExtractionSchema, {
        ...(ctx?.signal ? { signal: ctx?.signal } : {}),
        ...(ctx?.repair ? { repair: ctx?.repair } : {}),
      });
      if (!result.ok) {
        return { status: "failed", failure: result.failure };
      }
      const parsed = result.output;

      // 引用完整性：先逐项校验可选的 assessments/plots；一条坏数据只丢一条，不让整个抽取失败。
      const diagnostics: Diagnostic[] = [];
      const spanIds = new Set(spans.map((s) => s.id));
      const assessments = (parsed.assessments ?? []).flatMap((raw) => {
        const result = AssessmentSchema.safeParse(raw);
        if (!result.success) {
          diagnostics.push({
            code: "KNOWLEDGE_INVALID_ASSESSMENT",
            severity: "warning",
            message: `评判结构不合格，已丢弃：${result.error.issues.map((issue) => issue.message).join("；")}`,
          });
          return [];
        }
        const assessment = result.data;
        if (spanIds.has(assessment.spanId)) return [assessment];
        diagnostics.push({
          code: "KNOWLEDGE_UNKNOWN_SPAN",
          severity: "warning",
          message: `评判引用了不存在的原文片段 ${assessment.spanId}，已丢弃`,
          targetRef: assessment.spanId,
        });
        return [];
      });

      // 坐标事实：先校验结构，再丢弃没有区间/点的空事实；最多保留 1 个。
      const plots = (parsed.plots ?? [])
        .flatMap((raw) => {
          const result = KnowledgePlotSchema.safeParse(raw);
          if (!result.success) {
            diagnostics.push({
              code: "KNOWLEDGE_INVALID_PLOT",
              severity: "warning",
              message: `坐标事实结构不合格，已丢弃：${result.error.issues.map((issue) => issue.message).join("；")}`,
            });
            return [];
          }
          const plot = result.data;
          const hasContent =
            plot.kind === "cartesian"
              ? plot.curves.length > 0
              : (plot.intervals?.length ?? 0) > 0 || (plot.points?.length ?? 0) > 0;
          if (hasContent) return [plot];
          diagnostics.push({
            code: "KNOWLEDGE_PLOT_EMPTY",
            severity: "warning",
            message: "坐标事实没有可画内容，已丢弃",
          });
          return [];
        })
        .slice(0, 1);

      // 主抽取常把“先判断关键条件”只写进理由，不产出 key 评判；数值课再补一次聚焦抽取。
      const numericQuestion = /\d/.test(question) && /时间|秒|速度|加速度|位移|距离|浓度|温度|价格|人数|产量|比例|效率/.test(question);
      if (numericQuestion && spans.length > 0 && !assessments.some((assessment) => assessment.verdict === "key")) {
        const extra = await runModelExtraction(
          activeChat,
          KEY_CONDITION_PROMPT.system,
          KEY_CONDITION_PROMPT.render({
            input: JSON.stringify({
              question,
              spans: spans.map((span) => ({ id: span.id, kind: span.kind, text: span.text })),
              conclusion: parsed.conclusion ?? null,
            }),
          }).user,
          KeyConditionExtractionSchema,
          { ...(ctx?.signal ? { signal: ctx.signal } : {}) }
        );
        const keyAssessment = extra.ok ? AssessmentSchema.safeParse(extra.output.assessment ?? undefined) : undefined;
        if (keyAssessment?.success && keyAssessment.data.verdict === "key" && spanIds.has(keyAssessment.data.spanId)) {
          assessments.push(keyAssessment.data);
          diagnostics.push({ code: "KNOWLEDGE_KEY_CONDITION_FALLBACK", severity: "info", message: "主抽取没有关键条件评判，已补抽并保留" });
          if (extra.ok) {
            const keyPlot = KnowledgePlotSchema.safeParse(extra.output.plot ?? undefined);
            if (keyPlot.success && keyPlot.data.kind === "numberline") {
              const plot = { ...keyPlot.data, spanId: keyAssessment.data.spanId };
              const hasContent = (plot.intervals?.length ?? 0) > 0 || (plot.points?.length ?? 0) > 0;
              // 补抽结果专门针对关键条件；主抽取里没有挂载点的图让位给它。
              if (hasContent) {
                if (plots.length === 0) plots.push(plot);
                else if (!plots[0]!.spanId) plots[0] = plot;
              }
            }
          }
        }
      }

      // 几何事实：结构校验后至少要有可画内容；最多保留 1 个。
      let geometry = (parsed.geometry ?? [])
        .flatMap((raw) => {
          const result = KnowledgeGeometrySchema.safeParse(raw);
          if (!result.success) {
            diagnostics.push({
              code: "KNOWLEDGE_INVALID_GEOMETRY",
              severity: "warning",
              message: `几何事实结构不合格，已丢弃：${result.error.issues.map((issue) => issue.message).join("；")}`,
            });
            return [];
          }
          const fact = result.data;
          const hasContent = (fact.segments?.length ?? 0) > 0 || (fact.polygons?.length ?? 0) > 0 || (fact.circles?.length ?? 0) > 0;
          if (hasContent) return [fact];
          diagnostics.push({
            code: "KNOWLEDGE_GEOMETRY_EMPTY",
            severity: "warning",
            message: "几何事实没有可画内容，已丢弃",
          });
          return [];
        })
        .slice(0, 1);

      // 主抽取常把几何题当普通叙述，不主动给 geometry；几何题再补一次专门的抽取。
      if (geometry.length === 0 && /三角形|四边形|矩形|正方形|圆|角度|∠|边长|周长|面积|直角|斜边|半径|直径/.test(question)) {
        const extra = await runModelExtraction(
          activeChat,
          GEOMETRY_PROMPT.system,
          GEOMETRY_PROMPT.render({ input: JSON.stringify({ question }) }).user,
          GeometryExtractionSchema,
          { ...(ctx?.signal ? { signal: ctx.signal } : {}) }
        );
        if (extra.ok && extra.output.geometry) {
          geometry = [extra.output.geometry];
          diagnostics.push({ code: "KNOWLEDGE_GEOMETRY_FALLBACK", severity: "info", message: "主抽取没有几何事实，已补抽并保留" });
        }
      }

      // 有 warning / blocking 级不确定项时，不把结论置信度留在 high。
      const serious = parsed.uncertainties.some((uncertainty) => uncertainty.severity !== "info");
      // 解释引用只能指向本次抽取的 claims；模型偶尔写成 cN / 旧 id，先过滤再交给下游。
      const claimIds = new Set(parsed.claims.map((claim) => claim.id));
      const unknownExplanationRefs = (parsed.conclusion?.explanationClaimRefs ?? []).flat().filter((id) => !claimIds.has(id));
      if (unknownExplanationRefs.length > 0) {
        diagnostics.push({
          code: "KNOWLEDGE_UNKNOWN_EXPLANATION_CLAIM",
          severity: "warning",
          message: `解释引用不存在的主张，已丢弃：${[...new Set(unknownExplanationRefs)].join(", ")}`,
        });
      }
      const explanationClaimRefs = parsed.conclusion?.explanationClaimRefs?.map((refs) =>
        refs.filter((id) => claimIds.has(id))
      );
      const conclusion = parsed.conclusion
        ? {
            ...parsed.conclusion,
            ...(explanationClaimRefs ? { explanationClaimRefs } : {}),
            ...(serious && parsed.conclusion.confidence === "high" ? { confidence: "medium" as const } : {}),
          }
        : undefined;
      if (serious && parsed.conclusion?.confidence === "high") {
        diagnostics.push({
          code: "KNOWLEDGE_CONFIDENCE_CAPPED",
          severity: "info",
          message: "存在 warning 级不确定项，结论置信度从 high 降为 medium",
        });
      }

      const output: KnowledgePack = {
        id: `kp-${contentHash(input.source).slice(0, 10)}`,
        concepts: parsed.concepts,
        claims: parsed.claims,
        relations: parsed.relations,
        uncertainties: parsed.uncertainties,
        frame: { ...parsed.frame, requiredCapabilities: [] },
        ...(conclusion ? { conclusion } : {}),
        ...(assessments.length > 0 ? { assessments } : {}),
        ...(plots.length > 0 ? { plots } : {}),
        ...(geometry.length > 0 ? { geometry } : {}),
        modelProvenance: {
          provider: activeChat.id,
          model: result.model,
          promptVersion: KNOWLEDGE_PROMPT.version,
          ...(capabilities.explanationUnits && !hasOptionSpans && (conclusion?.explanation?.length ?? 0) > 0
            ? { explanationUnitsPromptVersion: EXPLANATION_UNITS_STRICT_PROMPT_VERSION }
            : {}),
          inputHash: contentHash(input.source).slice(0, 16),
        },
      };

      // 实验：以刚生成的 explanation 为底稿再组织一次 units；失败只降级，不阻断 Knowledge。
      if (capabilities.explanationUnits && !hasOptionSpans && (output.conclusion?.explanation?.length ?? 0) > 0) {
        const draftLength = output.conclusion!.explanation!.reduce((sum, text) => sum + text.length, 0);
        const promptOptions = { strictDraft: true, maxTotalChars: Math.ceil(draftLength * 1.2) };
        const unitsPrompt = buildExplanationUnitsPrompt(explanationUnitsPromptInput(question, output), promptOptions);
        const unitsResult = await runModelExtraction(activeChat, unitsPrompt.system, unitsPrompt.user, ExplanationUnitsFileSchema, {
          ...(ctx?.signal ? { signal: ctx.signal } : {}),
        });
        if (!unitsResult.ok) {
          diagnostics.push({
            code: "KNOWLEDGE_UNITS_FAILED",
            severity: "warning",
            message: `解释单元生成失败，沿用原有 explanation：${unitsResult.failure.code}`,
          });
        } else {
          const unitDiagnostics = validateExplanationUnits(unitsResult.output.units, output);
          if (unitDiagnostics.some((item) => item.severity === "error")) {
            diagnostics.push({
              code: "KNOWLEDGE_UNITS_INVALID",
              severity: "warning",
              message: "解释单元引用不合格，沿用原有 explanation",
            });
          } else {
            const coverage = draftRefCoverage(unitsResult.output.units, output.conclusion?.explanationClaimRefs ?? []);
            if (coverage.missing.length > 0) {
              diagnostics.push({
                code: "KNOWLEDGE_UNITS_DRAFT_REFS_DROPPED",
                severity: "warning",
                message: `解释单元丢失 draft 依据：${coverage.missing.join(", ")}，沿用原有 explanation`,
              });
            } else {
              output.explanationUnits = unitsResult.output.units;
            }
          }
        }
      }

      return { status: "succeeded", output, diagnostics };
    },
  };
}
