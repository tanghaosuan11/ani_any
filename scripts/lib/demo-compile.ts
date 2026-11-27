/**
 * 演示案例的编译壳（pnpm demo 的演示页与 pnpm build:demo 的播放器内置案例共用）。
 *
 * - 示意图示例：组件快照 → 文档 → 先编译一次拿时长 → 生成与时长对齐的补间轨道 → 重编译；
 *   两个入口只在参数上不同（视口、是否铺满舞台、画布上限），文本测量统一用真实字宽。
 * - 内容案例（golden）：用生产的领域装配（buildWorkflow：组件、能力快照、导演 / 版式策略、编译设置），
 *   只跑 direction → composition → compile，内容模型由案例直接给出，演示画面与用户实际生成一致。
 */
import {
  ContentModelSchema,
  type CompiledArtifact,
  type ComponentRecipe,
  type ComponentSnapshot,
  type ContentModel,
  type SceneAnimation,
  type SceneDocument,
  type Viewport,
} from "@aniany/contracts";
import { FONT_METRICS_PROFILE } from "@aniany/core";
import { compileDocument } from "@aniany/engine";
import { InMemoryArtifactStore, InMemoryCacheStore, InMemoryRunStore, defineStage, runPipeline } from "@aniany/pipeline";
import type { DiagramExample } from "./diagram-examples";
import { withComponentFingerprint } from "@aniany/components/fingerprint";
import { forbiddenModel } from "./live-run";
import { buildWorkflow, type DomainProfile } from "./profiles";

export interface DiagramCompileOptions {
  viewport: Viewport;
  documentId: string;
  snapshotId: string;
  /** 铺满舞台（交给布局放大）。 */
  contentFit?: "fill";
  /** 画布上限（缺省跟随视口）。 */
  limits?: Record<string, number>;
}

function snapshot(recipe: ComponentRecipe, id: string): ComponentSnapshot {
  return withComponentFingerprint({ schemaVersion: "component-snapshot/1", id, targetProfile: "web", components: [recipe] });
}

function documentFor(example: DiagramExample, animations: SceneAnimation[], options: DiagramCompileOptions): SceneDocument {
  return {
    schemaVersion: "2.0",
    id: options.documentId,
    language: "zh",
    theme: { id: "classroom" },
    assets: [],
    scenes: [
      {
        id: "s1",
        layout: { template: "center", ...(options.contentFit ? { contentFit: options.contentFit } : {}) },
        nodes: [{ id: "n-b1", componentType: example.recipe.type, props: example.spec }],
        beats: [{ id: "b1", narration: { text: example.narration }, timeline: [] }],
        ...(animations.length > 0 ? { animations } : {}),
      },
    ],
  };
}

/** 编译一个示意图示例：补间轨道与讲解时长对齐。编译不通过时抛错（带诊断）。 */
export function compileDiagramExample(example: DiagramExample, options: DiagramCompileOptions): { playable: string; duration: number } {
  const settings = {
    themePreset: "classroom",
    measurerProfile: FONT_METRICS_PROFILE,
    layoutEngine: { id: "stack", version: "1" },
    components: snapshot(example.recipe, options.snapshotId),
    limits: options.limits ?? {},
    viewport: options.viewport,
  };
  const base = compileDocument(documentFor(example, [], options), settings);
  const baseDuration = (JSON.parse(base.playable) as { duration: number }).duration;
  const artifact = compileDocument(documentFor(example, example.animations(baseDuration), options), settings);
  if (!artifact.ok) {
    throw new Error(`${example.id} 编译失败：${artifact.issues.map((i) => `${i.code}:${i.message}`).join("; ")}`);
  }
  return { playable: artifact.playable, duration: (JSON.parse(artifact.playable) as { duration: number }).duration };
}

/**
 * 内容案例：生产装配里只保留 lesson-script → staging → compile，content-model 换成直接给出案例内容模型的桩阶段。
 * 物料属于可选依赖，不装配即视为没有（不调用模型）。
 */
export async function compileContentCase(contentModel: ContentModel, question: string, profile: DomainProfile): Promise<CompiledArtifact> {
  const production = buildWorkflow(profile, { chat: forbiddenModel, figureModel: forbiddenModel }, { stagingMode: "scene-staging" });
  const given = defineStage({
    id: "content-model",
    kind: "pure",
    contractVersion: "1",
    implementationVersion: "golden",
    dependencies: [],
    // 桩阶段没有输入。
    input: { parse: () => ({}) },
    output: ContentModelSchema,
    capabilities: {},
    cache: { mode: "never", keyParts: [] },
    failure: { retryableCodes: [], maxAttempts: 1 },
    artifactKind: "content-model",
    artifactSchemaVersion: "content-model/1",
    bind: () => ({}),
    execute: async () => ({ status: "succeeded", output: contentModel, diagnostics: [] }),
  });
  const keep = new Set(["lesson-script", "staging", "compile"]);
  const workflow = { ...production, stages: [given, ...production.stages.filter((stage) => keep.has(stage.id))] };
  const runtime = { store: new InMemoryArtifactStore(), runStore: new InMemoryRunStore(), cacheStore: new InMemoryCacheStore() };
  const result = await runPipeline(runtime, workflow, { seed: { question, language: "zh" } });
  const ref = result.outputs["compile"];
  if (result.manifest.status !== "completed" || !ref) {
    const failed = result.manifest.stageRuns.find((run) => run.status === "failed");
    throw new Error(`${question} 编排失败：${failed?.stageId ?? "?"} ${failed?.failure?.message ?? ""}`);
  }
  const artifact = (await runtime.store.read(ref)).payload as CompiledArtifact;
  if (!artifact.ok) throw new Error(`${question} 编译失败：${artifact.issues.map((i) => `${i.code}:${i.message}`).join("; ")}`);
  return artifact;
}

