import { z } from "zod";
import {
  ContentModelSchema,
  DerivationBundleSchema,
  KnowledgePackSchema,
  SourceBundleSchema,
  type ContentModel,
  type DerivationBundle,
  type Diagnostic,
  type DomainPack,
  type KnowledgePack,
  type SourceBundle,
  type Step,
} from "@aniany/contracts";
import { contentHash } from "@aniany/contracts/hash";
import type { PipelineStage } from "@aniany/contracts";
import { attachGeometry, attachPlots } from "./content-model-assessments";
import { comparisonTable } from "./content-model-comparison";
import {
  choiceSteps,
  materialBlocks,
  narrativeSteps,
  projectFacts,
  relationKnowledgeStep,
  solverSteps,
} from "./content-model-steps";
import { requestedLayout } from "./layout-policy";

/**
 * content-model 阶段：计算型或抽取型内容模型。
 *
 * 有 DomainPack 求解器时是纯函数阶段（computed），否则走 narrative 抽取（model）。
 * frame 取自 knowledge.frame 并透传到 ContentModel.frame，供 direction 消费。
 * 领域事实由求解器产出（computed），或由 knowledge 的 claims 映射（narrative）。
 */

export interface ContentModelInput {
  knowledge: KnowledgePack;
  source: SourceBundle;
  /** derivation 阶段的逐行推导；缺省或为空 = 解答题按理由讲解。 */
  derivation?: DerivationBundle;
}

export interface ContentModelCapabilities {
  /**
   * 求解器（带 semantic 的领域包）：按顺序尝试，第一个解得出的产出确定性步骤；都解不了走推导 / 理由。
   * 求解器按能力注入，通用装配也可以提供。
   */
  solvers?: readonly DomainPack[];
  /** 在 claims 里带上 verification / confidence，供导演做不确定措辞；缺省不带。 */
  claimStatus?: boolean;
}

export function defineContentModelStage(capabilities: ContentModelCapabilities = {}): PipelineStage<ContentModelInput, ContentModel, ContentModelCapabilities> {
  const solvers = (capabilities.solvers ?? []).filter((pack) => pack.semantic);

  return {
    id: "content-model",
    kind: "pure",
    contractVersion: "1",
    implementationVersion: "19",
    dependencies: [
      { stageId: "knowledge", artifactKind: "knowledge-pack", schemaVersion: "knowledge-pack/1" },
      { stageId: "source", artifactKind: "source-bundle", schemaVersion: "source-bundle/1" },
      { stageId: "derivation", artifactKind: "derivation-bundle", schemaVersion: "derivation-bundle/1", optional: true },
    ],
    input: z.object({ knowledge: KnowledgePackSchema, source: SourceBundleSchema, derivation: DerivationBundleSchema.optional() }),
    output: ContentModelSchema,
    capabilities,
    cache: { mode: "content", keyParts: [] },
    failure: { retryableCodes: [], maxAttempts: 1 },
    artifactKind: "content-model",
    artifactSchemaVersion: "content-model/1",
    bind: (ports) => ({
      knowledge: ports.deps["knowledge"] as KnowledgePack,
      source: ports.deps["source"] as SourceBundle,
      derivation: ports.deps["derivation"] as DerivationBundle | undefined,
    }),

    async execute(_ctx, input) {
      const { knowledge, source } = input;
      const frame = knowledge.frame;
      const spans = source.spans ?? [];

      // 事实投影：概念 / 主张 / 关系（关系类型归一化为封闭枚举）。
      const { entities, claims: claimRefs, relations: relationRefs } = projectFacts(knowledge, capabilities.claimStatus === true);

      // 兜底：没有求解器、没有结论、也没有逐项评判时，至少把 claims 当理由讲。
      let steps: Step[] = knowledge.claims.map((c) => ({
        id: `step-${c.id}`,
        kind: "reason",
        description: c.text,
        claimRefs: [c.id],
      }));
      let domainPayload: ContentModel["domainPayload"];
      let effectiveFrame = frame;
      let answer: ContentModel["answer"];
      let sections: ContentModel["sections"];

      // 有求解器且问题可解 → 优先用确定性求解器，不被 LLM 的 contentKind 误判挡住。
      // （LLM 常把「解方程」标成 procedural，导致只显示旁白文本、没有公式步骤。）
      const solution = solverSteps(solvers, source, frame);
      if (solution) {
        steps = solution.steps;
        effectiveFrame = solution.effectiveFrame;
        domainPayload = solution.domainPayload;
        answer = solution.answer;
      }

      const diagnostics: Diagnostic[] = [];
      const assessments = solution ? [] : (knowledge.assessments ?? []);

      if (!solution) {
        // 选择题（至少评判了一个选项）优先：按原文顺序逐项讲（关键条件在前、选项 A→D），最后给结论。
        const choice = choiceSteps({ knowledge, spans, assessments, diagnostics });
        if (choice) {
          steps = choice.steps;
          answer = choice.answer;
        } else {
          // 非选择题：题干关键条件在前，结论在后；中间有逐行推导就按小问推导，否则沿用逐条理由。
          const narrative = narrativeSteps({ knowledge, source, frame, derivation: input.derivation, diagnostics });
          if (narrative) {
            steps = narrative.steps;
            answer = narrative.answer;
            sections = narrative.sections;
            effectiveFrame = narrative.effectiveFrame;
          }
        }
      }

      // 存在概念间关系：给出事实性的知识点步骤（本题涉及哪些关系）；讲不讲、何时讲由 direction 的策略决定。
      if (!solution) {
        const relationStep = relationKnowledgeStep(knowledge, new Set(entities.map((entity) => entity.id)));
        if (relationStep) steps = [relationStep, ...steps];
      }

      // 讲解材料：有步骤引用原文或讲题目本身时，把原文的块（题干整段、各选项，不含分句）按原文顺序带给下游。
      const material = materialBlocks(steps, spans);
      // TODO: 求解器方程课的具体解是点/等式，目前不画；其余按挂载点绑定到步骤。
      const plots = !solution ? attachPlots(knowledge.plots, steps, diagnostics) : undefined;
      const geometry = !solution ? attachGeometry(knowledge.geometry, steps) : undefined;
      // 新版 knowledge 不再产出 layout；旧产物仍可透传。缺省时从用户问题里取请求事实。
      const layout = knowledge.layout ?? requestedLayout(source.request.question ?? "");
      const last = knowledge.claims.at(-1);
      const comparison = effectiveFrame.contentKind === "comparative" ? comparisonTable(knowledge, entities, relationRefs, steps) : undefined;

      const output: ContentModel = {
        schemaVersion: "content-model/1",
        id: `cm-${contentHash(knowledge).slice(0, 10)}`,
        kind: effectiveFrame.contentKind,
        frame: effectiveFrame,
        sourceRefs: [source.id],
        entities,
        claims: claimRefs,
        relations: relationRefs,
        ...(comparison ? { comparison } : {}),
        steps: steps.length > 0 ? steps : undefined,
        ...(sections ? { sections } : {}),
        ...(material ? { material } : {}),
        ...(plots ? { plots } : {}),
        ...(geometry ? { geometry } : {}),
        // layout 是用户明确要求的结构化版式（请求事实），与导演的视觉决策无关；
        // 原样交给 composition 选模板。
        ...(layout ? { layout } : {}),
        answer,
        target: last ? { id: last.id, description: last.text } : undefined,
        assumptions: [],
        uncertainties: knowledge.uncertainties.map((u) => ({ id: u.id, note: u.note, severity: u.severity })),
        domainPayload,
      };

      return { status: "succeeded", output, diagnostics };
    },
  };
}
