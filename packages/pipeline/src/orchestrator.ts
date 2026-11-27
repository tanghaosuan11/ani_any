import { randomUUID } from "node:crypto";
import type {
  ArtifactEnvelope,
  ArtifactRef,
  Schema,
  StageContext,
  StageFailure,
} from "@aniany/contracts";
import { computeCacheKey } from "./cache-key";
import { ERROR_CODES, runStage } from "./executor";
import { contentHash } from "./hash";
import type {
  CacheEntry,
  PipelineRunManifest,
  PipelineRuntime,
  PipelineStage,
  RunOptions,
  RunResult,
  RunStatus,
  StageBind,
  StageNode,
  StageRunRecord,
  TokenUsage,
  WorkflowDefinition,
} from "./types";
import { PipelineError } from "./types";
import { UsageMeter, withUsage } from "./usage";

/** 类型安全地把作者侧 StageDefinition 擦除为执行器同质的 StageNode。 */
export function defineStage<I, O, C>(stage: PipelineStage<I, O, C>): StageNode {
  return {
    id: stage.id,
    kind: stage.kind,
    contractVersion: stage.contractVersion,
    implementationVersion: stage.implementationVersion,
    dependencies: stage.dependencies,
    cache: stage.cache,
    failure: stage.failure,
    capabilities: stage.capabilities,
    input: stage.input as Schema<unknown>,
    output: stage.output as Schema<unknown>,
    artifactKind: stage.artifactKind,
    artifactSchemaVersion: stage.artifactSchemaVersion,
    bind: stage.bind as StageBind<unknown>,
    cacheExtras: stage.cacheExtras,
    execute: (ctx, input) => stage.execute(ctx as StageContext<C>, input as I),
  };
}

/* ---- 依赖解析：装配里没有的可选依赖视为不存在 ---- */

/** 返回只含实际生效依赖的阶段列表；缺少必选依赖时报错（缺少可选依赖不报错）。 */
function resolveDependencies(stages: StageNode[], seeded: ReadonlySet<string>): StageNode[] {
  const ids = new Set(stages.map((s) => s.id));
  return stages.map((s) => {
    for (const d of s.dependencies) {
      if (!ids.has(d.stageId) && !seeded.has(d.stageId) && !d.optional) {
        throw new PipelineError(ERROR_CODES.CONTRACT_UNKNOWN_DEPENDENCY, `阶段 ${s.id} 依赖不存在的阶段 ${d.stageId}`);
      }
    }
    const present = s.dependencies.filter((d) => ids.has(d.stageId) || seeded.has(d.stageId));
    return present.length === s.dependencies.length ? s : { ...s, dependencies: present };
  });
}

/* ---- 拓扑排序（Kahn），校验环 ---- */

function topoSort(stages: StageNode[], seeded: ReadonlySet<string>): StageNode[] {
  const byId = new Map(stages.map((s) => [s.id, s]));
  const dependents = new Map<string, string[]>();
  const indegree = new Map<string, number>();

  for (const s of stages) {
    indegree.set(s.id, s.dependencies.filter((d) => byId.has(d.stageId)).length);
    dependents.set(s.id, []);
    for (const d of s.dependencies) {
      if (!byId.has(d.stageId) && !seeded.has(d.stageId)) {
        throw new PipelineError(
          ERROR_CODES.CONTRACT_UNKNOWN_DEPENDENCY,
          `阶段 ${s.id} 依赖不存在的阶段 ${d.stageId}`
        );
      }
    }
  }
  for (const s of stages) {
    for (const d of s.dependencies) {
      if (byId.has(d.stageId)) dependents.get(d.stageId)?.push(s.id);
    }
  }

  const queue = stages.filter((s) => indegree.get(s.id) === 0).map((s) => s.id);
  const order: StageNode[] = [];
  while (queue.length > 0) {
    const id = queue.shift()!;
    order.push(byId.get(id)!);
    for (const dep of dependents.get(id) ?? []) {
      const next = indegree.get(dep)! - 1;
      indegree.set(dep, next);
      if (next === 0) queue.push(dep);
    }
  }
  if (order.length !== stages.length) {
    throw new PipelineError(ERROR_CODES.CONTRACT_CYCLE, "阶段依赖存在环");
  }
  return order;
}

function downstreamClosure(root: string, byId: Map<string, StageNode>): string[] {
  const dependents = new Map<string, string[]>();
  for (const s of byId.values()) {
    for (const d of s.dependencies) {
      const list = dependents.get(d.stageId) ?? [];
      list.push(s.id);
      dependents.set(d.stageId, list);
    }
  }
  const result: string[] = [];
  const queue = [root];
  const seen = new Set<string>();
  while (queue.length > 0) {
    const id = queue.shift()!;
    if (seen.has(id)) continue;
    seen.add(id);
    result.push(id);
    for (const dep of dependents.get(id) ?? []) queue.push(dep);
  }
  return result;
}

/* ---- 运行主循环 ---- */

/** 两组输入引用的内容是否一致（按上游阶段 + contentHash 比较，与顺序无关）。 */
function sameInputs(a: ArtifactRef[], b: ArtifactRef[]): boolean {
  if (a.length !== b.length) return false;
  const key = (r: ArtifactRef) => `${r.producerStageId}:${r.contentHash}`;
  const set = new Set(a.map(key));
  return b.every((r) => set.has(key(r)));
}

function skippedRecord(opts: {
  stageId: string;
  contractVersion: string;
  reason: "cache" | "upstream-failure" | "resume" | "seed";
  now: string;
  sourceStageRunId?: string;
  outputRef?: ArtifactRef;
  cacheKey?: string;
  inputRefs?: ArtifactRef[];
  implementationVersion?: string;
}): StageRunRecord {
  return {
    stageId: opts.stageId,
    stageRunId: randomUUID(),
    status: "skipped",
    contractVersion: opts.contractVersion,
    ...(opts.implementationVersion !== undefined ? { implementationVersion: opts.implementationVersion } : {}),
    inputRefs: opts.inputRefs ?? [],
    outputRef: opts.outputRef,
    cacheKey: opts.cacheKey,
    skippedSourceStageRunId: opts.sourceStageRunId,
    skipReason: opts.reason,
    attempts: 0,
    repairs: 0,
    startedAt: opts.now,
    completedAt: opts.now,
  };
}

/**
 * 恢复时上次产物能否复用：未被强制重跑、输入内容未变、实现版本一致。
 * `reuseModelOutputs` 放宽：model 阶段的产物视为录音，实现版本变化、或上游确定性阶段按新代码现算后
 * 输入哈希不同，也照样复用，用于「只重跑确定性阶段、不调用模型」。
 */
function canReuse(
  prev: StageRunRecord | undefined,
  stage: StageNode,
  inputRefs: ArtifactRef[],
  forced: Set<string>,
  reuseModelOutputs: boolean
): prev is StageRunRecord {
  if (!prev || forced.has(stage.id)) return false;
  if (reuseModelOutputs && stage.kind === "model") return true;
  return sameInputs(prev.inputRefs, inputRefs) && prev.implementationVersion === stage.implementationVersion;
}

export async function runPipeline(
  runtime: PipelineRuntime,
  workflow: WorkflowDefinition,
  options: RunOptions
): Promise<RunResult> {
  // 时钟可注入（测试给固定时间）；每个阶段前后各取一次，清单里是真实耗时（审计信息，不进 contentHash）。
  const clock = () => (runtime.now ?? (() => new Date()))().toISOString();
  const runStartedAt = clock();
  const runId = options.runId ?? randomUUID();
  const seeded = new Set(Object.keys(options.seedOutputs ?? {}));
  const stages = resolveDependencies(workflow.stages, seeded);
  const byId = new Map(stages.map((s) => [s.id, s]));
  const order = topoSort(stages, seeded);
  const settings = options.settings ?? {};
  const runningStatus = options.runningStatus ?? "running";
  const usage = options.usage ?? new UsageMeter();
  let runFailure: StageFailure | undefined;

  // 1. 恢复：校验 workflowId + workflowVersion + contractVersion。
  const reused = new Map<string, ArtifactRef>();
  const previous = new Map<string, StageRunRecord>();
  if (options.resumeRunId) {
    const prev = await runtime.runStore.load(options.resumeRunId);
    if (!prev) {
      throw new PipelineError(ERROR_CODES.RESUME_NOT_FOUND, `未找到可恢复的运行 ${options.resumeRunId}`);
    }
    if (prev.workflowId !== workflow.id || prev.workflowVersion !== workflow.version) {
      throw new PipelineError(
        ERROR_CODES.RESUME_MISMATCH,
        `恢复校验失败：workflow ${prev.workflowId}/${prev.workflowVersion} 与当前 ${workflow.id}/${workflow.version} 不一致`
      );
    }
    for (const rec of prev.stageRuns) {
      const stage = byId.get(rec.stageId);
      if (!stage) continue;
      if (rec.status === "succeeded" && rec.contractVersion !== stage.contractVersion) {
        throw new PipelineError(
          ERROR_CODES.RESUME_MISMATCH,
          `恢复校验失败：阶段 ${rec.stageId} 的 contractVersion（${rec.contractVersion}）与当前（${stage.contractVersion}）不一致`
        );
      }
      if (rec.status === "succeeded" && rec.outputRef) {
        reused.set(rec.stageId, rec.outputRef);
      }
      if (rec.status !== "failed" && rec.outputRef) previous.set(rec.stageId, rec);
    }
  }

  // 2. 强制重跑集合。
  const forced = new Set<string>(options.rerunStageIds ?? []);
  if (options.rerunFrom) {
    if (!byId.has(options.rerunFrom)) {
      throw new PipelineError(ERROR_CODES.CONTRACT_UNKNOWN_DEPENDENCY, `rerunFrom 指向不存在的阶段 ${options.rerunFrom}`);
    }
    for (const id of downstreamClosure(options.rerunFrom, byId)) forced.add(id);
  }
  if (options.rerunPureStages) {
    for (const stage of byId.values()) if (stage.kind !== "model") forced.add(stage.id);
  }

  const outputs = new Map<string, ArtifactRef>(Object.entries(options.seedOutputs ?? {}));
  const stageRuns: StageRunRecord[] = [];
  const blocked = new Set<string>();
  let hasFailure = false;
  let cancelled = false;
  let currentStage: StageNode | undefined;

  const tokensOf = (value: TokenUsage | undefined): number =>
    value ? value.inputTokens + value.outputTokens + value.reasoningTokens : 0;

  const budgetFailure = (stageId: string): StageFailure | undefined => {
    const budget = options.budget;
    if (!budget) return undefined;
    const stageTokens = tokensOf(usage.forStage(stageId));
    const stageLimit = budget.maxStageTokens?.[stageId];
    if (stageLimit !== undefined && stageTokens > stageLimit) {
      return { code: ERROR_CODES.BUDGET_EXCEEDED, message: `阶段 ${stageId} 用量 ${stageTokens} 超过上限 ${stageLimit}`, retryable: false };
    }
    const totalTokens = tokensOf(usage.total());
    if (budget.maxTokens !== undefined && totalTokens > budget.maxTokens) {
      return { code: ERROR_CODES.BUDGET_EXCEEDED, message: `模型总用量 ${totalTokens} 超过上限 ${budget.maxTokens}`, retryable: false };
    }
    return undefined;
  };

  const persist = async (status: RunStatus): Promise<void> => {
    try {
      await runtime.runStore.save({
        runId,
        workflowId: workflow.id,
        workflowVersion: workflow.version,
        status,
        seedHash: contentHash(options.seed),
        stageRuns: [...stageRuns],
        createdAt: runStartedAt,
        updatedAt: clock(),
        outputs: Object.fromEntries(outputs),
        ...(usage.total() ? { usage: usage.total() } : {}),
        ...(runFailure ? { failure: runFailure } : {}),
      });
    } catch (err) {
      throw new PipelineError(
        ERROR_CODES.STORAGE_WRITE_FAILED,
        `运行状态写入失败：${err instanceof Error ? err.message : String(err)}`
      );
    }
  };

  try {
    if (!options.skipInitialPersist) await persist(runningStatus);
    for (const stage of order) {
      currentStage = stage;
      if (options.signal?.aborted) {
        cancelled = true;
        await persist("cancelled");
        break;
      }
      const now = clock();

      const seededRef = options.seedOutputs?.[stage.id];
      if (seededRef) {
        outputs.set(stage.id, seededRef);
        stageRuns.push(skippedRecord({ stageId: stage.id, contractVersion: stage.contractVersion, reason: "seed", now, outputRef: seededRef }));
        await persist(runningStatus);
        continue;
      }

      // 上游失败 → 本阶段及其下游跳过。
      if (stage.dependencies.some((d) => blocked.has(d.stageId))) {
        blocked.add(stage.id);
        stageRuns.push(skippedRecord({ stageId: stage.id, contractVersion: stage.contractVersion, reason: "upstream-failure", now }));
        hasFailure = true;
        await persist(runningStatus);
        continue;
      }

      // 解析依赖 payload + 校验 schemaVersion。
      const depsPayload: Record<string, unknown> = {};
      const inputRefs: ArtifactRef[] = [];
      let depError: string | undefined;
      let depErrorCode: string = ERROR_CODES.CONTRACT_VERSION_MISMATCH;
      for (const d of stage.dependencies) {
        const ref = outputs.get(d.stageId) ?? reused.get(d.stageId);
        if (!ref) {
          depErrorCode = ERROR_CODES.CONTRACT_UNKNOWN_DEPENDENCY;
          depError = `阶段 ${stage.id} 依赖 ${d.stageId} 的产物缺失`;
          break;
        }
        if (ref.schemaVersion !== d.schemaVersion) {
          depError = `阶段 ${stage.id} 依赖 ${d.stageId} 的 schemaVersion ${ref.schemaVersion} 与声明 ${d.schemaVersion} 不一致`;
          break;
        }
        try {
          const env = await runtime.store.read(ref);
          depsPayload[d.stageId] = env.payload;
          inputRefs.push(ref);
        } catch (err) {
          depErrorCode = ERROR_CODES.CONTRACT_INPUT_INVALID;
          depError = `阶段 ${stage.id} 读取上游 ${d.stageId} 失败：${err instanceof Error ? err.message : String(err)}`;
          break;
        }
      }
      if (depError) {
        const failure = { code: depErrorCode, message: depError, retryable: false };
        stageRuns.push({
          stageId: stage.id,
          stageRunId: randomUUID(),
          status: "failed",
          contractVersion: stage.contractVersion,
          inputRefs,
          attempts: 0,
          repairs: 0,
          failure,
          startedAt: now,
          completedAt: now,
        });
        blocked.add(stage.id);
        hasFailure = true;
        await persist(runningStatus);
        continue;
      }

      // 恢复：可复用则直接沿用上次产物，不依赖缓存命中。
      const prev = previous.get(stage.id);
      if (canReuse(prev, stage, inputRefs, forced, options.reuseModelOutputs === true)) {
        outputs.set(stage.id, prev.outputRef!);
        stageRuns.push(
          skippedRecord({
            stageId: stage.id,
            contractVersion: stage.contractVersion,
            reason: "resume",
            now,
            sourceStageRunId: prev.skippedSourceStageRunId ?? prev.stageRunId,
            outputRef: prev.outputRef,
            inputRefs,
            ...(prev.implementationVersion !== undefined ? { implementationVersion: prev.implementationVersion } : {}),
          })
        );
        await persist(runningStatus);
        continue;
      }

      // 缓存判断（mode != never 且未被强制重跑）。
      let cacheKey: string | undefined;
      let cached: CacheEntry | undefined;
      if (stage.cache.mode !== "never" && !forced.has(stage.id)) {
        const extras: Record<string, unknown> = {};
        if (stage.cache.mode === "seeded") extras.seedHash = contentHash(options.seed);
        const stageExtras = stage.cacheExtras?.() ?? {};
        cacheKey = computeCacheKey({
          stageId: stage.id,
          contractVersion: stage.contractVersion,
          implementationVersion: stage.implementationVersion,
          dependencyHashes: inputRefs.map((r) => ({ stageId: r.producerStageId, contentHash: r.contentHash })),
          settings,
          extras: { ...extras, ...stageExtras },
        });
        // 缓存读失败按未命中处理，不能让整次运行失败。
        try {
          cached = await runtime.cacheStore.get(cacheKey);
        } catch {
          cached = undefined;
        }
      }

      if (cached) {
        outputs.set(stage.id, cached.ref);
        stageRuns.push(
          skippedRecord({
            stageId: stage.id,
            contractVersion: stage.contractVersion,
            implementationVersion: stage.implementationVersion,
            reason: "cache",
            now,
            sourceStageRunId: cached.stageRunId,
            outputRef: cached.ref,
            cacheKey,
            inputRefs,
          })
        );
        await persist(runningStatus);
        continue;
      }

      // 执行。
      const stageRunId = randomUUID();
      const ctx: StageContext<unknown> = {
        runId,
        stageRunId,
        capabilities: stage.capabilities,
        readArtifact: (ref) => runtime.store.read(ref),
        ...(options.signal ? { signal: options.signal } : {}),
      };
      const ports = {
        seed: options.seed,
        deps: depsPayload,
        settings,
        capabilities: stage.capabilities,
      };

      const res = await withUsage(usage, stage.id, () => runStage({ stage, ports, ctx, signal: options.signal }));
      const completedAt = clock();
      const stageUsage = usage.forStage(stage.id);
      const failOnBudget = async (): Promise<boolean> => {
        const failure = budgetFailure(stage.id);
        if (!failure) return false;
        runFailure = failure;
        hasFailure = true;
        blocked.add(stage.id);
        await persist("failed");
        return true;
      };

      if (res.outcome.status === "succeeded") {
        const envelope: ArtifactEnvelope<unknown> = {
          kind: stage.artifactKind,
          schemaVersion: stage.artifactSchemaVersion,
          producer: {
            stageId: stage.id,
            contractVersion: stage.contractVersion,
            implementationVersion: stage.implementationVersion,
            runId,
            stageRunId,
          },
          inputRefs,
          payload: res.outcome.output,
          diagnostics: res.outcome.diagnostics,
        };
        let ref: ArtifactRef;
        try {
          ref = await runtime.store.put(envelope);
        } catch (err) {
          stageRuns.push({
            stageId: stage.id,
            stageRunId,
            status: "failed",
            contractVersion: stage.contractVersion,
            inputRefs,
            cacheKey,
            attempts: res.attempts,
            repairs: res.repairs,
            failure: {
              code: ERROR_CODES.INTERNAL,
              message: `写入产物失败：${err instanceof Error ? err.message : String(err)}`,
              retryable: false,
            },
            ...(stageUsage ? { usage: stageUsage } : {}),
            startedAt: now,
            completedAt,
          });
          blocked.add(stage.id);
          hasFailure = true;
          await persist(runningStatus);
          if (await failOnBudget()) break;
          continue;
        }
        outputs.set(stage.id, ref);
        stageRuns.push({
          stageId: stage.id,
          stageRunId,
          status: "succeeded",
          contractVersion: stage.contractVersion,
          implementationVersion: stage.implementationVersion,
          inputRefs,
          outputRef: ref,
          cacheKey,
          attempts: res.attempts,
          repairs: res.repairs,
          ...(stageUsage ? { usage: stageUsage } : {}),
          startedAt: now,
          completedAt,
        });
        if (cacheKey) {
          try {
            await runtime.cacheStore.set(cacheKey, { ref, stageRunId });
          } catch {
            // 缓存写失败不影响阶段产物与 manifest。
          }
        }
        await persist(runningStatus);
        if (await failOnBudget()) break;
      } else {
        stageRuns.push({
          stageId: stage.id,
          stageRunId,
          status: "failed",
          contractVersion: stage.contractVersion,
          inputRefs,
          cacheKey,
          attempts: res.attempts,
          repairs: res.repairs,
          failure: res.outcome.failure,
          ...(stageUsage ? { usage: stageUsage } : {}),
          startedAt: now,
          completedAt,
        });
        if (res.outcome.failure.code === ERROR_CODES.CANCELLED) {
          cancelled = true;
          await persist("cancelled");
          break;
        }
        blocked.add(stage.id);
        hasFailure = true;
        await persist(runningStatus);
        if (await failOnBudget()) break;
      }
    }
} catch (err) {
  const code = (err as { code?: unknown }).code;
  if (code === ERROR_CODES.STORAGE_WRITE_FAILED) {
    runFailure = { code, message: err instanceof Error ? err.message : String(err), retryable: true };
    hasFailure = true;
  } else if (!currentStage || !stageRuns.some((run) => run.stageId === currentStage!.id)) {
    const at = clock();
    const failure = {
      code: ERROR_CODES.INTERNAL,
      message: err instanceof Error ? err.message : String(err),
      retryable: false,
      details: {
        errorName: err instanceof Error ? err.name : typeof err,
        ...(err instanceof Error && err.stack ? { stack: err.stack } : {}),
      },
    };
    stageRuns.push({
      stageId: currentStage?.id ?? "pipeline",
      stageRunId: randomUUID(),
      status: "failed",
      contractVersion: currentStage?.contractVersion ?? "?",
      inputRefs: [],
      attempts: 0,
      repairs: 0,
      failure,
      startedAt: at,
      completedAt: at,
    });
  }
  hasFailure = true;
  if ((err as { code?: unknown }).code === ERROR_CODES.CANCELLED) cancelled = true;
}

  const status = cancelled
    ? "cancelled"
    : runFailure
      ? "failed"
      : hasFailure
        ? (options.failureStatus ?? "failed")
        : "completed";
  const manifest: PipelineRunManifest = {
    runId,
    workflowId: workflow.id,
    workflowVersion: workflow.version,
    status,
    seedHash: contentHash(options.seed),
    stageRuns,
    createdAt: runStartedAt,
    updatedAt: clock(),
    outputs: Object.fromEntries(outputs),
    ...(usage.total() ? { usage: usage.total() } : {}),
    ...(runFailure ? { failure: runFailure } : {}),
  };
  await runtime.runStore.save(manifest);

  return { manifest, outputs: Object.fromEntries(outputs) };
}
