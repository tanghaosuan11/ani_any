/**
 * 播放器内 AI 生成的服务端逻辑（Vite dev middleware 调用）。
 *
 * circuit：knowledge → figure-plan（OpenCode Go）→ direction → composition → compile
 * auto：代数/通用链路（knowledge → content-model → direction → composition → compile）
 *
 * 只返回 playable；provider/key 不进入客户端。
 * 落盘到 ai-runs/<runId>/ 的只有模型阶段的产物 + 运行清单 + meta（并写入历史索引）；
 * 确定性阶段（含编译结果）不落盘，打开历史时按当前代码现算（scripts/lib/live-run）。
 *
 * 先播后补：调用方给了 onPreview 且领域声明了可延后阶段时，先交付不含这些阶段的版本，
 * 再原地续跑补上（scripts/lib/progressive）；补全失败时课程保持首个版本，不算生成失败。
 */
import type {
  AnswerDocument,
  ArtifactRef,
  CompiledArtifact,
  FigureMaterialBundle,
  FlowMaterial,
  RunRequest,
  ScenarioMaterial,
  SceneRepresentation,
} from "@aniany/contracts";
import { stagingPolicyFromDirection } from "@aniany/contracts";
import type { BuildInputSnapshot, PipelineRunManifest, RunBudget, RunResult } from "@aniany/pipeline";
import { contentHash, runPipeline } from "@aniany/pipeline";
import { createBuildInputSnapshot, createBuildWorkflow, createStagingBuildWorkflow } from "@aniany/workflow/build";
import { withAnswerStage } from "@aniany/workflow";
import { resolveVisualEnvironment } from "@aniany/authoring";
import { GenerationTimer, writeTimingFile, type GenerationTiming, type Span } from "./generation-timing";
import { createRuntimeModels, type RuntimeModels } from "./llm";
import { buildWorkflow, LESSON_KNOWLEDGE_CONCEPTS, resolveProfileWithDecision, type ResolvedProfile } from "./profiles";
import { shouldGenerateExplanationUnits } from "./explanation-units-scope";
import { runProgressive } from "./progressive";
import { coverageGate, openRun, readAnswer, readCompiled, readCoverage, stageSummaries } from "./run-artifacts";
import { runExclusive } from "./run-executor";
import { newRunId } from "./run-id";
import { prepareRunAudio, resolveAudioConfig } from "./lesson-audio";
import { recordRun, type RunMeta } from "./run-history";
import { publishRun, type BuildInfo, type CompiledPlayable, type PublishCommit } from "./run-publisher";

export interface GeneratePlayableRequest {
  question?: string;
  /** 单篇文档输入；与 question 至少有一个。 */
  document?: { id?: string; title?: string; text: string; format: "text" | "markdown" };
  /** 同时产出文本回答；只在播放器「答案+动画」使用。 */
  mixed?: boolean;
  /** 本次运行的 token 预算；缺省读 ANIANY_MAX_TOKENS。 */
  budget?: RunBudget;
  /** Knowledge 生成 explanationUnits；默认 true，传 false 关闭。 */
  explanationUnits?: boolean;
  /** 作者链路；缺省 scene-staging，legacy 用于回滚。 */
  stagingMode?: "legacy" | "scene-staging";
  /** 给出时启用先播后补：首个可播版本就绪即回调（之后返回值是补全后的版本）。 */
  onPreview?: (preview: GeneratedPlayable) => Promise<void> | void;
}

function keepVersions(env: NodeJS.ProcessEnv = process.env): number {
  const keep = Number(env.ANIANY_KEEP_VERSIONS);
  return Number.isFinite(keep) && keep > 0 ? Math.floor(keep) : 3;
}

function budgetFromEnv(env: NodeJS.ProcessEnv = process.env): RunBudget | undefined {
  const raw = env.ANIANY_MAX_TOKENS;
  if (!raw) return undefined;
  const maxTokens = Number(raw);
  return Number.isFinite(maxTokens) && maxTokens > 0 ? { maxTokens } : undefined;
}

export interface GeneratePlayableDependencies {
  models?: RuntimeModels;
  resolveProfile?: (models: Pick<RuntimeModels, "chat">, question: string) => Promise<ResolvedProfile>;
  baseDir?: string;
}

export interface GeneratedAudio {
  status: "pending" | "ready" | "failed" | "none";
  url?: string;
  durationMs?: number;
  error?: string;
}

export interface GeneratedPlayable {
  /** 本次生成的本地 run id（ai-runs/<runId>/）。 */
  runId: string;
  /** 对应 Build 输入快照 id。 */
  buildId?: string;
  /** 对应 Playable 记录 id。 */
  playableId?: string;
  /** Build/Playable 记录失败原因；不影响 playable 返回。 */
  buildError?: string;
  /** 本次是否真正切换了当前发布指针。 */
  commit?: PublishCommit;
  playable: string;
  duration: number;
  model: string;
  /** mixed 运行同时返回文本回答。 */
  answer?: AnswerDocument;
  /** LLM 选出的领域 profile id（circuit / algebra / general）。 */
  kind: string;
  /** 领域展示标签（由 profile 提供，客户端不硬编码映射）。 */
  label: string;
  /** 路由决策（模型选择或关键词兜底），用于日志/审计。 */
  routing: { domain: string; source: "solver" | "keyword" | "model" | "fallback" };
  stages: Array<{ stageId: string; status: string; attempts: number; repairs: number }>;
  /** 生成耗时统计（发起 → 编译完成）。 */
  timing: GenerationTiming;
  /** units 版本编译失败后自动回退到无 units 的结果；值为失败原因。 */
  explanationUnitsFallback?: string;
  /** 先播后补的增强状态（未启用时没有）。 */
  enhancement?: RunMeta["enhancement"];
  /** 语音状态；preview 版本没有。 */
  audio?: GeneratedAudio;
}

/** 只启动后台合成，不阻塞课程返回；命中缓存时直接 ready。 */
function startRunAudio(runId: string, outDir: string, playable: string): GeneratedAudio {
  try {
    const config = resolveAudioConfig();
    if (!config) return { status: "none" };
    const info = prepareRunAudio(runId, outDir, playable, config);
    return {
      status: info.status,
      ...(info.url ? { url: info.url } : {}),
      ...(info.durationMs !== undefined ? { durationMs: info.durationMs } : {}),
      ...(info.error ? { error: info.error } : {}),
    };
  } catch (err) {
    return { status: "failed", error: err instanceof Error ? err.message : String(err) };
  }
}


type Accepted = CompiledPlayable;

/** 单进程串行：避免两个生成请求交错写同一个运行目录。 */
export function generatePlayable(request: GeneratePlayableRequest, deps: GeneratePlayableDependencies = {}): Promise<GeneratedPlayable> {
  return runExclusive(async () => {
    if (request.explanationUnits === false) return generatePlayableOnce(request, deps);
    try {
      return await generatePlayableOnce(request, deps);
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      // 只在编译 / 领域校验 / 覆盖失败时回退；模型/网络错误继续抛出。
      if (!/编译失败|生成失败|覆盖|越界/.test(message)) throw error;
      try {
        const fallback = await generatePlayableOnce({ ...request, explanationUnits: false }, deps);
        return { ...fallback, explanationUnitsFallback: message };
      } catch (fallbackError) {
        const fallbackMessage = fallbackError instanceof Error ? fallbackError.message : String(fallbackError);
        throw new Error(`${message}；回退无 units 版本也失败：${fallbackMessage}`);
      }
    }
  });
}

async function generatePlayableOnce(request: GeneratePlayableRequest, deps: GeneratePlayableDependencies): Promise<GeneratedPlayable> {
  const question = request.question?.trim() ?? "";
  const documentText = request.document?.text?.trim() ?? "";
  if (!question && !documentText) throw new Error("问题或文档不能为空");
  if (question.length > 1000) throw new Error("问题最多 1000 字");
  if (request.document && !documentText) throw new Error("文档内容不能为空");
  const document = request.document
    ? {
        id: request.document.id ?? `doc-${contentHash(request.document.text).slice(0, 10)}`,
        ...(request.document.title ? { title: request.document.title } : {}),
        text: request.document.text,
        format: request.document.format,
      }
    : undefined;
  const subject = question || document?.title || "文档";

  const timer = new GenerationTimer();
  const start = timer.now();
  const raw = deps.models ?? createRuntimeModels();
  const chat = timer.wrap(raw.chat);
  const vision = raw.vision ? timer.wrapVision(raw.vision) : undefined;
  const models = {
    ...raw,
    chat,
    figureModel: raw.figureModel === raw.chat || !raw.figureModel ? chat : timer.wrap(raw.figureModel),
    // 情景模型与 chat 相同时复用同一个计时包装（耗时统计不重复）。
    scenarioChat: !raw.scenarioChat || raw.scenarioChat === raw.chat ? chat : timer.wrap(raw.scenarioChat),
  };
  // 用户不选模式，由模型在注册领域中选 profile。
  const routingStart = timer.now();
  const { profile, decision } = await (deps.resolveProfile ?? resolveProfileWithDecision)(models, subject);
  const routing: Span = { start: routingStart, end: timer.now() };
  const explanationUnits = request.explanationUnits !== false && shouldGenerateExplanationUnits(profile, subject);
  const stagingMode = request.stagingMode ?? "scene-staging";
  const stagingEnvironment =
    stagingMode === "scene-staging"
      ? resolveVisualEnvironment({
          catalog: profile.visualCatalog,
          components: profile.components,
          capability: profile.capabilitySnapshot,
        })
      : undefined;
  const stagingPolicy =
    stagingMode === "scene-staging"
      ? stagingPolicyFromDirection(profile.domainPack.direction, profile.domainPack.composition.layout)
      : undefined;
  const fullWorkflow = buildWorkflow(profile, models, {
    ...(vision ? { vision } : {}),
    knowledgeConcepts: LESSON_KNOWLEDGE_CONCEPTS,
    hedgeUnverified: true,
    scenarioSkipComputed: true,
    ...(explanationUnits ? { explanationUnits: true } : {}),
    stagingMode,
  });
  const buildStageWorkflow = stagingEnvironment
    ? createStagingBuildWorkflow({
        staging: {
          environment: stagingEnvironment,
          components: profile.components,
          ...(stagingPolicy ? { policy: stagingPolicy } : {}),
          ...(profile.domainPack.composition.composeProps
            ? { composeProps: profile.domainPack.composition.composeProps }
            : {}),
          language: "zh",
        },
        compile: profile.compileSettings,
      })
    : createBuildWorkflow({
        composition: {
          components: profile.components,
          visualCatalog: profile.visualCatalog,
          ...(profile.domainPack.composition.layout ? { layoutPolicy: profile.domainPack.composition.layout } : {}),
          ...(profile.domainPack.composition.composeProps ? { composeProps: profile.domainPack.composition.composeProps } : {}),
        },
        compile: profile.compileSettings,
      });
  const buildStageIds = new Set(buildStageWorkflow.stages.map((stage) => stage.id));
  const authoringWorkflowBase = {
    ...fullWorkflow,
    stages: fullWorkflow.stages.filter((stage) => !buildStageIds.has(stage.id)),
  };
  const authoringWorkflow = request.mixed ? withAnswerStage(authoringWorkflowBase) : authoringWorkflowBase;
  const budget = request.budget ?? budgetFromEnv();
  const deferred = new Set(request.onPreview ? (profile.deferred ?? []).filter((id) => fullWorkflow.stages.some((stage) => stage.id === id)) : []);

  const runId = newRunId();
  // 模型阶段产物需要保存；compile 也要落盘，PlayableRecord 才会指向可读产物。
  const modelStageIds = new Set(authoringWorkflow.stages.filter((stage) => stage.kind === "model").map((stage) => stage.id));
  const opened = openRun(runId, { durableStageIds: new Set([...modelStageIds, "compile"]), ...(deps.baseDir ? { baseDir: deps.baseDir } : {}) });
  const { outDir, runtime } = opened;
  const seed: RunRequest = {
    ...(question ? { question } : {}),
    ...(document ? { document } : {}),
    ...(request.mixed ? { mode: "lesson" as const, presentation: "mixed" as const } : document ? { mode: "lesson" as const, presentation: "visual" as const } : {}),
    language: "zh",
  };
  const createdAt = new Date().toISOString();
  const identity = {
    source: "player" as const,
    question: subject,
    createdAt,
    domain: profile.id,
    label: profile.label,
    model: models.label,
    routing: decision,
    knowledgeConcepts: LESSON_KNOWLEDGE_CONCEPTS,
    hedgeUnverified: true,
    ...(explanationUnits ? { explanationUnits: true } : {}),
    stagingMode,
  };
  const pipelineStart = timer.now();
  let firstPlayableAt: number | undefined;
  let manifest: PipelineRunManifest | undefined;
  /** 汇总耗时并写 timing.json；成功、失败都记。 */
  const finishTiming = (): GenerationTiming => {
    const timing = timer.summarize({
      start,
      end: timer.now(),
      routing,
      pipeline: { start: pipelineStart, end: timer.now() },
      ...(firstPlayableAt !== undefined ? { firstPlayableAt } : {}),
      ...(manifest ? { manifest } : {}),
    });
    writeTimingFile(outDir, timing);
    return timing;
  };

  /** 一趟结果能否交付：编译成功、领域校验与覆盖检查通过；不通过时抛错（文案给用户看）。 */
  const accept = async (result: RunResult): Promise<Accepted> => {
    const compiled = await readCompiled(runtime.store, result);
    if (!compiled) {
      const failure = result.manifest.stageRuns.find((s) => s.status === "failed");
      throw new Error(`生成失败：${failure?.failure?.code ?? "UNKNOWN"} ${failure?.failure?.message ?? ""}`.trim());
    }
    const compileRef = result.outputs["compile"];
    if (!compileRef) throw new Error("生成失败：缺少编译产物");
    if (profile.validate) {
      const representationRef = result.outputs["staging"] ?? result.outputs["composition"];
      if (representationRef) {
        const representation = (await runtime.store.read(representationRef)).payload as SceneRepresentation;
        const failure = profile.validate(representation);
        if (failure) throw new Error(failure);
      }
    }
    if (!compiled.ok) throw new Error(`编译失败：${compiled.issues.map((i) => i.message).join("；")}`);
    const rejected = coverageGate(await readCoverage(runtime.store, result));
    if (rejected) throw new Error(rejected);
    return { playable: compiled.playable, compiled, compileRef };
  };

  /** 冻结一次 Build 的输入。 */
  const snapshotFor = async (authoring: RunResult): Promise<BuildInputSnapshot | undefined> => {
    const contentModel = authoring.outputs["content-model"];
    if (!contentModel) return undefined;
    const environment = {
      componentSnapshotId: profile.components.id,
      componentFingerprint: profile.components.contentHash,
      domainPackId: profile.domainPack.id,
      domainPackVersion: profile.domainPack.version,
      capabilitySnapshotId: profile.capabilitySnapshot.id,
      compileSettingsId: contentHash(profile.compileSettings).slice(0, 16),
    };
    const versions = {
      workflow: `${authoringWorkflow.id}/${authoringWorkflow.version}`,
      contract: stagingMode === "scene-staging" ? "build/2" : "build/1",
      implementation: "1",
      componentSnapshot: profile.components.contentHash,
      domainPack: `${profile.domainPack.id}/${profile.domainPack.version}`,
    };
    if (stagingMode === "scene-staging") {
      const lessonScript = authoring.outputs["lesson-script"];
      if (!lessonScript) return undefined;
      const flowMaterial = authoring.outputs["flow-material"];
      const scenarioMaterial = authoring.outputs["scenario-material"];
      const figureMaterial = authoring.outputs["figure-material"];
      return createBuildInputSnapshot({
        store: runtime.store,
        runId,
        contentModel,
        lessonScript,
        stagingMode,
        ...(flowMaterial || scenarioMaterial || figureMaterial
          ? {
              materials: {
                ...(flowMaterial ? { flowMaterial } : {}),
                ...(scenarioMaterial ? { scenarioMaterial } : {}),
                ...(figureMaterial ? { figureMaterial } : {}),
              },
            }
          : {}),
        environment,
        versions,
      });
    }
    const direction = authoring.outputs["direction"];
    if (!direction) return undefined;
    const figurePlan = authoring.outputs["figure-plan"];
    const scenario = authoring.outputs["scenario"];
    const flowPlan = authoring.outputs["flow-plan"];
    return createBuildInputSnapshot({
      store: runtime.store,
      runId,
      contentModel,
      direction,
      ...(figurePlan || scenario || flowPlan
        ? { enhancements: { ...(figurePlan ? { figurePlan } : {}), ...(scenario ? { scenario } : {}), ...(flowPlan ? { flowPlan } : {}) } }
        : {}),
      environment,
      versions,
    });
  };

  /** 用固定输入快照跑一次 Build。 */
  const buildFrom = async (snapshot: BuildInputSnapshot): Promise<{ result: RunResult; accepted: Accepted }> => {
    const seedOutputs: Record<string, ArtifactRef> = {
      "content-model": snapshot.contentModel,
      ...(snapshot.direction ? { direction: snapshot.direction } : {}),
      ...(snapshot.lessonScript ? { "lesson-script": snapshot.lessonScript } : {}),
      ...(snapshot.materials?.flowMaterial ? { "flow-material": snapshot.materials.flowMaterial } : {}),
      ...(snapshot.materials?.scenarioMaterial ? { "scenario-material": snapshot.materials.scenarioMaterial } : {}),
      ...(snapshot.materials?.figureMaterial ? { "figure-material": snapshot.materials.figureMaterial } : {}),
      ...(snapshot.enhancements?.figurePlan ? { "figure-plan": snapshot.enhancements.figurePlan } : {}),
      ...(snapshot.enhancements?.scenario ? { scenario: snapshot.enhancements.scenario } : {}),
      ...(snapshot.enhancements?.flowPlan ? { "flow-plan": snapshot.enhancements.flowPlan } : {}),
    };
    const stagingMaterials =
      stagingMode === "scene-staging"
        ? {
            flowMaterial: snapshot.materials?.flowMaterial
              ? ((await runtime.store.read(snapshot.materials.flowMaterial)).payload as FlowMaterial)
              : undefined,
            scenarioMaterial: snapshot.materials?.scenarioMaterial
              ? ((await runtime.store.read(snapshot.materials.scenarioMaterial)).payload as ScenarioMaterial)
              : undefined,
            figureMaterial: snapshot.materials?.figureMaterial
              ? ((await runtime.store.read(snapshot.materials.figureMaterial)).payload as FigureMaterialBundle)
              : undefined,
          }
        : undefined;
    const buildWorkflow =
      stagingEnvironment && stagingMaterials
        ? createStagingBuildWorkflow({
            staging: {
              environment: stagingEnvironment,
              components: profile.components,
              ...(stagingPolicy ? { policy: stagingPolicy } : {}),
              ...(profile.domainPack.composition.composeProps
                ? { composeProps: profile.domainPack.composition.composeProps }
                : {}),
              language: "zh",
              materials: {
                ...(stagingMaterials.flowMaterial ? { flowMaterial: stagingMaterials.flowMaterial } : {}),
                ...(stagingMaterials.scenarioMaterial ? { scenarioMaterial: stagingMaterials.scenarioMaterial } : {}),
                ...(stagingMaterials.figureMaterial ? { figureMaterial: stagingMaterials.figureMaterial } : {}),
              },
            },
            compile: profile.compileSettings,
          })
        : buildStageWorkflow;
    const result = await runPipeline(runtime, buildWorkflow, {
      seed: null,
      runId: snapshot.buildId,
      seedOutputs,
      settings: { compile: profile.compileSettings },
    });
    return { result, accepted: await accept(result) };
  };

  const mergeRuns = (authoring: RunResult, build: RunResult): RunResult => ({
    ...build,
    outputs: { ...authoring.outputs, ...build.outputs },
    manifest: {
      ...build.manifest,
      stageRuns: [...authoring.manifest.stageRuns, ...build.manifest.stageRuns],
      outputs: { ...authoring.outputs, ...build.outputs },
      ...(authoring.manifest.usage ? { usage: authoring.manifest.usage } : {}),
    },
  });

  /** 写 meta 与历史索引；record 时同时记录 Build / Playable / 发布指针。 */
  interface PublishOptions {
    enhancement?: RunMeta["enhancement"];
    record?: boolean;
    existingBuild?: BuildInfo;
    withAudio?: boolean;
  }

  const publish = async (
    authoring: RunResult,
    build: RunResult,
    snapshot: BuildInputSnapshot,
    accepted: Accepted,
    options: PublishOptions = {}
  ): Promise<GeneratedPlayable> => {
    const { enhancement, record = true, existingBuild, withAudio = false } = options;
    const result = mergeRuns(authoring, build);
    manifest = result.manifest;
    const answer = await readAnswer(runtime.store, result);
    const timing = finishTiming();
    const published = await publishRun({
      runId,
      opened,
      result,
      identity: { ...identity, timing },
      accepted,
      snapshot,
      ...(enhancement ? { enhancement } : {}),
      record,
      ...(existingBuild ? { existingBuild } : {}),
      keepVersions: keepVersions(),
    });
    const audio = withAudio ? startRunAudio(runId, outDir, accepted.playable) : undefined;
    return {
      runId,
      ...(published.buildId ? { buildId: published.buildId } : {}),
      ...(published.playableId ? { playableId: published.playableId } : {}),
      ...(published.buildError ? { buildError: published.buildError } : {}),
      commit: published.commit,
      playable: accepted.playable,
      duration: published.durationMs ?? 0,
      model: models.label,
      ...(answer ? { answer } : {}),
      kind: profile.id,
      label: profile.label,
      routing: decision,
      stages: result.manifest.stageRuns.map((s) => ({ stageId: s.stageId, status: s.status, attempts: s.attempts, repairs: s.repairs })),
      timing,
      ...(enhancement ? { enhancement } : {}),
      ...(audio ? { audio } : {}),
    };
  };

  let preview:
    | { authoring: RunResult; build: RunResult; snapshot: BuildInputSnapshot; accepted: Accepted; buildInfo?: BuildInfo; delivered: GeneratedPlayable }
    | undefined;
  try {
    const { first, final } = await runProgressive(runtime, authoringWorkflow, {
      seed,
      runId,
      deferred,
      ...(budget ? { budget } : {}),
      onFirst: async (authoring) => {
        const snapshot = await snapshotFor(authoring);
        if (!snapshot) throw new Error("Authoring 结果缺少 Build 输入");
        const built = await buildFrom(snapshot);
        firstPlayableAt = timer.now();
        const delivered = await publish(authoring, built.result, snapshot, built.accepted, {
          enhancement: { status: "pending", stages: [...deferred] },
        });
        const buildInfo = delivered.buildId
          ? { buildId: delivered.buildId, ...(delivered.playableId ? { playableId: delivered.playableId } : {}), ...(delivered.buildError ? { error: delivered.buildError } : {}) }
          : delivered.buildError
            ? { error: delivered.buildError }
            : undefined;
        preview = { authoring, build: built.result, snapshot, accepted: built.accepted, buildInfo, delivered };
        await request.onPreview?.(delivered);
      },
    });
    if (!final) {
      const snapshot = await snapshotFor(first);
      if (!snapshot) throw new Error("Authoring 结果缺少 Build 输入");
      const built = await buildFrom(snapshot);
      return await publish(first, built.result, snapshot, built.accepted, { withAudio: true });
    }
    const failed = final.manifest.stageRuns.find((run) => run.status === "failed");
    if (failed) throw new Error(`补全失败：${failed.failure?.message ?? failed.stageId}`);
    const snapshot = await snapshotFor(final);
    if (!snapshot) throw new Error("Authoring 结果缺少 Build 输入");
    const built = await buildFrom(snapshot);
    return await publish(final, built.result, snapshot, built.accepted, {
      enhancement: { status: "done", stages: [...deferred] },
      withAudio: true,
    });
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    // 首个版本已交付：增强失败不推翻已在播放的课，历史里记下失败原因，课程保持首个版本。
    if (preview) {
      return await publish(preview.authoring, preview.build, preview.snapshot, preview.accepted, {
        enhancement: { status: "failed", stages: [...deferred], error: message },
        record: false,
        existingBuild: preview.buildInfo,
        withAudio: true,
      });
    }
    // 失败也留痕：meta 里记录问题/领域/模型/错误，便于在历史里看到失败样本。
    recordRun({
      ...identity,
      runId,
      status: "failed",
      compiledOk: false,
      error: message,
      timing: finishTiming(),
      ...(manifest ? { stages: stageSummaries(manifest) } : {}),
    });
    throw err;
  }
}
