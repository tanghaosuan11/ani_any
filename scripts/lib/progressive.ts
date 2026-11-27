/**
 * 先播后补（渐进生成）：同一个运行分两趟跑流水线。
 *
 * 1. 首趟：装配里去掉可延后的增强阶段（它们是下游的可选依赖，流水线视为不存在），产出能先播的课；
 * 2. 补全：用完整装配按同一运行原地续跑（resume）：输入没变的阶段直接复用（不重复调用模型），
 *    只执行增强阶段，依赖它的下游阶段因输入变化自动重跑。
 *
 * 不改任何阶段；「哪些阶段可以延后」由装配层声明，只能是不改变课程结构的增强（如情景浮层）。
 * 误把某个阶段的必选依赖声明为可延后时，首趟会因缺少必选依赖而报 CONTRACT_UNKNOWN_DEPENDENCY。
 * 两趟必须共用同一个运行时：确定性阶段的产物只在内存里，补全时要读到它们才能复用。
 */
import { runPipeline, UsageMeter, type PipelineRuntime, type RunOptions, type RunResult, type WorkflowDefinition } from "@aniany/pipeline";

/** 去掉可延后阶段的装配（id / 版本不变，补全时才能按同一运行续跑）。 */
export function withoutDeferred(workflow: WorkflowDefinition, deferred: ReadonlySet<string>): WorkflowDefinition {
  const removed = new Set(deferred);
  // 物料适配阶段是模型的必选下游；延后模型时一起拿掉，否则首趟会留下没有输入的适配阶段。
  const adapters = new Set(["flow-material", "scenario-material", "figure-material"]);
  let changed = true;
  while (changed) {
    changed = false;
    for (const stage of workflow.stages) {
      if (removed.has(stage.id) || !adapters.has(stage.id)) continue;
      if (stage.dependencies.some((dependency) => removed.has(dependency.stageId))) {
        removed.add(stage.id);
        changed = true;
      }
    }
  }
  return { ...workflow, stages: workflow.stages.filter((stage) => !removed.has(stage.id)) };
}

export interface ProgressiveRun {
  /** 首趟结果（没有可延后阶段时只有这一趟）。 */
  first: RunResult;
  /** 补全结果；没有可延后阶段、或首趟没有完成时为 undefined。 */
  final?: RunResult;
}

/**
 * 分两趟跑：首趟完成后先交给 onFirst（如推给播放器），再补全。
 * 补全阶段抛错不影响首趟已交付的结果，由调用方决定如何处理（这里原样抛出）。
 */
export async function runProgressive(
  runtime: PipelineRuntime,
  workflow: WorkflowDefinition,
  options: Pick<RunOptions, "seed" | "signal" | "budget" | "usage"> & { runId: string; deferred: ReadonlySet<string>; onFirst?: (first: RunResult) => Promise<void> | void }
): Promise<ProgressiveRun> {
  const present = workflow.stages.some((stage) => options.deferred.has(stage.id));
  const usage = options.usage ?? (options.budget ? new UsageMeter() : undefined);
  const base = {
    seed: options.seed,
    runId: options.runId,
    ...(options.signal ? { signal: options.signal } : {}),
    ...(options.budget ? { budget: options.budget } : {}),
    ...(usage ? { usage } : {}),
  };
  if (!present) return { first: await runPipeline(runtime, workflow, base) };

  const first = await runPipeline(runtime, withoutDeferred(workflow, options.deferred), base);
  if (first.manifest.status !== "completed") return { first };
  await options.onFirst?.(first);
  const final = await runPipeline(runtime, workflow, {
    ...base,
    resumeRunId: options.runId,
    runningStatus: first.manifest.status,
    skipInitialPersist: true,
    failureStatus: first.manifest.status,
  });
  return { first, final };
}
