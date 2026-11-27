import type {
  AssetSource,
  CapabilitySnapshot,
  CompileSettings,
  ComponentSnapshot,
  DomainPack,
  FigurePlanTask,
  PatternId,
  VisualCatalog,
} from "@aniany/contracts";
import type { ChatModel, VisionModel } from "@aniany/models";
import { defineStage, type WorkflowDefinition } from "@aniany/pipeline";
import { defineCompileStage } from "./compile-stage";
import {
  defineCompositionStage,
  defineContentModelStage,
  defineDirectionStage,
  defineFigurePlanStage,
  defineKnowledgeStage,
  defineScenarioStage,
  defineFlowPlanStage,
  defineDerivationStage,
  defineFigureMaterialStage,
  defineLessonScriptStage,
  defineSourceStage,
  defineStagingStage,
  defineFlowMaterialStage,
  defineScenarioMaterialStage,
  defineAnswerStage,
  resolveVisualEnvironment,
} from "@aniany/authoring";
import { stagingPolicyFromDirection, lessonScriptPolicyFromDirection } from "@aniany/contracts";
import { defineCoverageStage, defineLessonCoverageStage, defineLessonVerificationStage, defineVerificationStage } from "./horizontal-stages";

/**
 * @aniany/workflow：装配层。
 *
 * 把六个阶段、可选的推导 / 画面计划阶段（derivation / figure-plan / scenario）
 * 与只报告的横向阶段（coverage / verification）连成 DAG，
 * 注入能力（chat/vision/组件/能力快照/编译设置）。
 * 创作阶段在 @aniany/authoring（不 import engine），compile 阶段在此依赖 engine 能力包。
 */

export { defineCompileStage } from "./compile-stage";
export type { CompileInput, CompileCapabilities } from "./compile-stage";

export interface AuthoringWorkflowOptions {
  chat: ChatModel;
  /** 选择题理解用的快模型；缺省同 chat。 */
  choiceChat?: ChatModel;
  vision?: VisionModel;
  assetSource?: AssetSource;
  components: ComponentSnapshot;
  capabilitySnapshot: CapabilitySnapshot;
  /** 画面能力目录（槽位 / 来源 / 回退）；缺省不过滤主画面能力。 */
  visualCatalog?: VisualCatalog;
  compileSettings: CompileSettings;
  patterns?: PatternId[];
  domainPack?: DomainPack;
  /** 求解器列表（按顺序尝试）；缺省 = 领域包自带的求解器（有的话）。 */
  solvers?: readonly DomainPack[];
  /** 图规划模型；缺省不调用（figure-plan 输出空 bundle）。 */
  figureModel?: ChatModel;
  /** 图领域名（如 circuit）；缺省 generic。仅当注入 figureModel 时运行。 */
  figureDomain?: string;
  /** 图规划 few-shot 示例。 */
  figureExamples?: Array<{ question: string; plan: unknown }>;
  /** 图规划端口校验（如 circuitSymbols 的 pins）。 */
  figurePortResolver?: (symbol: string) => string[] | undefined;
  /** 图规划的领域额外说明（如力学的「只给力的种类/大小」）。 */
  figureInstructions?: string;
  /** 多学科族同课：多个图领域任务；提供时忽略单领域配置。 */
  figureTasks?: FigurePlanTask[];
  /** 情景面板模型；缺省不调用（scenario 输出空 bundle，讲解不带情景浮层）。 */
  scenarioModel?: ChatModel;
  /** 计算类课不生成情景面板。 */
  scenarioSkipComputed?: boolean;
  /** 解答题推导模型；缺省不调用（derivation 输出空推导，解答题按理由讲解）。 */
  derivationModel?: ChatModel;
  /** 解题流程图模型；缺省不调用（flow-plan 输出空 bundle，推导照常用板书）。 */
  flowModel?: ChatModel;
  /** 在 content-model 的 claims 里带上 verification / confidence，供导演做不确定措辞。 */
  hedgeUnverified?: boolean;
  /** 实验：Knowledge 生成可选 explanationUnits，ContentModel 投影为现有 Step；缺省关闭。 */
  explanationUnits?: boolean;
  /** 作者链路；缺省 scene-staging，legacy 仅用于回滚。 */
  stagingMode?: "legacy" | "scene-staging";
}

export interface AuthoringWorkflow {
  workflow: WorkflowDefinition;
  settings: Record<string, unknown>;
}

export function createAuthoringWorkflow(options: AuthoringWorkflowOptions): AuthoringWorkflow {
  // 求解器是能力：推导与内容模型用同一份（解得出就由求解器给步骤，推导不再调用模型）。
  const solvers = options.solvers ?? (options.domainPack?.semantic ? [options.domainPack] : []);
  const baseStages: WorkflowDefinition["stages"] = [
    defineStage(defineSourceStage({ vision: options.vision, assetSource: options.assetSource })),
    defineStage(
      defineKnowledgeStage({
        chat: options.chat,
        ...(options.choiceChat ? { fastChat: options.choiceChat } : {}),
        ...(options.explanationUnits ? { explanationUnits: true } : {}),
      })
    ),
    defineStage(defineDerivationStage({ model: options.derivationModel, solvers })),
    defineStage(defineContentModelStage({ solvers, claimStatus: options.hedgeUnverified === true })),
  ];

  const stagingMode = options.stagingMode ?? "scene-staging";
  if (stagingMode === "scene-staging") {
    if (!options.visualCatalog) throw new Error("scene-staging 需要 visualCatalog；旧路径请显式 stagingMode: \"legacy\"");
    const environment = resolveVisualEnvironment({
      catalog: options.visualCatalog,
      components: options.components,
      capability: options.capabilitySnapshot,
    });
    const stagingPolicy = stagingPolicyFromDirection(options.domainPack?.direction, options.domainPack?.composition.layout);
    const workflow: WorkflowDefinition = {
      id: "authoring+scene-staging",
      version: "1",
      stages: [
        ...baseStages,
        defineStage(defineLessonScriptStage({ policy: lessonScriptPolicyFromDirection(options.domainPack?.direction) })),
        ...(options.figureModel
          ? [
              defineStage(
                defineFigurePlanStage({
                  model: options.figureModel,
                  domain: options.figureDomain,
                  examples: options.figureExamples,
                  portResolver: options.figurePortResolver,
                  ...(options.figureInstructions ? { extraInstructions: options.figureInstructions } : {}),
                  ...(options.figureTasks ? { tasks: options.figureTasks } : {}),
                })
              ),
              defineStage(defineFigureMaterialStage()),
            ]
          : []),
        ...(options.flowModel
          ? [
              defineStage(defineFlowPlanStage({ model: options.flowModel })),
              defineStage(defineFlowMaterialStage()),
            ]
          : []),
        ...(options.scenarioModel
          ? [
              defineStage(defineScenarioStage({ model: options.scenarioModel, skipComputed: options.scenarioSkipComputed === true })),
              defineStage(defineScenarioMaterialStage()),
            ]
          : []),
        defineStage(
          defineStagingStage({
            environment,
            components: options.components,
            policy: stagingPolicy,
            ...(options.domainPack?.composition.composeProps
              ? { composeProps: options.domainPack.composition.composeProps }
              : {}),
            ...(options.domainPack?.composition.figureAliases
              ? { figureAliases: options.domainPack.composition.figureAliases }
              : {}),
          })
        ),
        defineStage(defineCompileStage({ settings: options.compileSettings, representationStageId: "staging" })),
        defineStage(defineLessonCoverageStage()),
        defineStage(defineLessonVerificationStage()),
      ],
    };
    return { workflow, settings: { compile: options.compileSettings } };
  }

  const workflow: WorkflowDefinition = {
    id: "authoring",
    version: "1",
    stages: [
      ...baseStages,
      defineStage(
        defineFigurePlanStage({
          model: options.figureModel,
          domain: options.figureDomain,
          examples: options.figureExamples,
          portResolver: options.figurePortResolver,
          ...(options.figureInstructions ? { extraInstructions: options.figureInstructions } : {}),
          ...(options.figureTasks ? { tasks: options.figureTasks } : {}),
        })
      ),
      defineStage(defineScenarioStage({ model: options.scenarioModel, skipComputed: options.scenarioSkipComputed === true })),
      defineStage(defineFlowPlanStage({ model: options.flowModel })),
      defineStage(defineDirectionStage({ capabilitySnapshot: options.capabilitySnapshot, directionPolicy: options.domainPack?.direction })),
      defineStage(defineCompositionStage({
        components: options.components,
        patterns: options.patterns,
        layoutPolicy: options.domainPack?.composition.layout,
        composeProps: options.domainPack?.composition.composeProps,
        ...(options.visualCatalog ? { visualCatalog: options.visualCatalog } : {}),
      })),
      defineStage(defineCompileStage({ settings: options.compileSettings })),
      // 横向能力：只报告，不被任何阶段依赖（不影响编译结果，也不阻断）。
      defineStage(defineCoverageStage()),
      defineStage(defineVerificationStage()),
    ],
  };

  return { workflow, settings: { compile: options.compileSettings } };
}

export interface AnswerWorkflowOptions {
  chat: ChatModel;
  /** 选择题理解用的快模型；缺省同 chat。 */
  choiceChat?: ChatModel;
  vision?: VisionModel;
  assetSource?: AssetSource;
}

/** 在 lesson workflow 上追加 answer 分支；answer 只依赖 source + knowledge，不影响编译。 */
export function withAnswerStage(base: WorkflowDefinition): WorkflowDefinition {
  return {
    ...base,
    id: `${base.id}+answer`,
    stages: [...base.stages, defineStage(defineAnswerStage())],
  };
}

/** 文本回答链路：只做输入归一化与理解，不进入 direction / composition / compile。 */
export function createAnswerWorkflow(options: AnswerWorkflowOptions): WorkflowDefinition {
  return {
    id: "answer",
    version: "1",
    stages: [
      defineStage(defineSourceStage({ vision: options.vision, assetSource: options.assetSource })),
      defineStage(
        defineKnowledgeStage({
          chat: options.chat,
          ...(options.choiceChat ? { fastChat: options.choiceChat } : {}),
        })
      ),
      defineStage(defineAnswerStage()),
    ],
  };
}
