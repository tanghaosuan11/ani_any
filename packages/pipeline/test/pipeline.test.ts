import { describe, expect, it } from "vitest";
import { z } from "zod";
import type {
  ArtifactRef,
  Schema,
  StageContext,
  StageDependency,
  StageFailure,
  StageOutcome,
} from "@aniany/contracts";
import {
  OverlayArtifactStore,
  PartitionedArtifactStore,
  OverlayRunStore,
  InMemoryArtifactStore,
  InMemoryCacheStore,
  InMemoryRunStore,
  contentHash,
  defineStage,
  runPipeline,
  type ArtifactStore,
  type PipelineRuntime,
  type PipelineStage,
  type RunResult,
  type StageInputPorts,
  type StageNode,
  type WorkflowDefinition,
} from "../src/index";

type Exec<I, O> = (input: I, ctx: StageContext<Record<string, never>>) => StageOutcome<O> | Promise<StageOutcome<O>>;

function mkStage<I, O>(opts: {
  id: string;
  deps?: StageDependency[];
  kind?: "pure" | "model" | "side-effect";
  contractVersion?: string;
  implementationVersion?: string;
  artifactKind: string;
  artifactSchemaVersion: string;
  input?: Schema<I>;
  output?: Schema<O>;
  cache?: { mode: "content" | "seeded" | "never"; keyParts: string[] };
  failure?: { retryableCodes: string[]; maxAttempts: number; repair?: "none" | "bounded" };
  bind?: (ports: StageInputPorts) => I;
  cacheExtras?: () => Record<string, unknown>;
  exec: Exec<I, O>;
}): PipelineStage<I, O, Record<string, never>> {
  return {
    id: opts.id,
    kind: opts.kind ?? "pure",
    contractVersion: opts.contractVersion ?? "1",
    implementationVersion: opts.implementationVersion ?? "1",
    dependencies: opts.deps ?? [],
    input: opts.input ?? (z.any() as Schema<I>),
    output: opts.output ?? (z.any() as Schema<O>),
    capabilities: {},
    cache: opts.cache ?? { mode: "never", keyParts: [] },
    failure: opts.failure ?? { retryableCodes: [], maxAttempts: 1 },
    artifactKind: opts.artifactKind,
    artifactSchemaVersion: opts.artifactSchemaVersion,
    bind: opts.bind ?? ((p: StageInputPorts) => p.seed as I),
    cacheExtras: opts.cacheExtras,
    execute: async (ctx: StageContext<Record<string, never>>, input: I) => opts.exec(input, ctx),
  };
}

const dep = (stageId: string, artifactKind: string, schemaVersion: string): StageDependency => ({
  stageId,
  artifactKind,
  schemaVersion,
});

function runtime(): PipelineRuntime {
  return {
    store: new InMemoryArtifactStore(),
    runStore: new InMemoryRunStore(),
    cacheStore: new InMemoryCacheStore(),
  };
}

async function payload(store: ArtifactStore, ref: ArtifactRef): Promise<unknown> {
  return (await store.read(ref)).payload;
}

function recordOf(result: RunResult, stageId: string) {
  return result.manifest.stageRuns.find((r) => r.stageId === stageId)!;
}

/** a: seed -> seed*2（seeded 缓存）；b: a -> a*10（content）；c: b -> b+1（content）。 */
function chainStages(overrides?: {
  aExec?: Exec<number, number>;
  bExec?: Exec<{ a: number }, number>;
  cExec?: Exec<{ b: number }, number>;
}): StageNode[] {
  return [
    defineStage(
      mkStage<number, number>({
        id: "a",
        artifactKind: "a",
        artifactSchemaVersion: "a/1",
        input: z.number(),
        output: z.number(),
        cache: { mode: "seeded", keyParts: [] },
        exec: overrides?.aExec ?? ((n) => ({ status: "succeeded", output: n * 2, diagnostics: [] })),
      })
    ),
    defineStage(
      mkStage<{ a: number }, number>({
        id: "b",
        deps: [dep("a", "a", "a/1")],
        artifactKind: "b",
        artifactSchemaVersion: "b/1",
        input: z.object({ a: z.number() }),
        output: z.number(),
        cache: { mode: "content", keyParts: [] },
        bind: (p) => ({ a: p.deps["a"] as number }),
        exec: overrides?.bExec ?? ((i) => ({ status: "succeeded", output: i.a * 10, diagnostics: [] })),
      })
    ),
    defineStage(
      mkStage<{ b: number }, number>({
        id: "c",
        deps: [dep("b", "b", "b/1")],
        artifactKind: "c",
        artifactSchemaVersion: "c/1",
        input: z.object({ b: z.number() }),
        output: z.number(),
        cache: { mode: "content", keyParts: [] },
        bind: (p) => ({ b: p.deps["b"] as number }),
        exec: overrides?.cExec ?? ((i) => ({ status: "succeeded", output: i.b + 1, diagnostics: [] })),
      })
    ),
  ];
}

const workflow = (stages: StageNode[], version = "1"): WorkflowDefinition => ({
  id: "w",
  version,
  stages,
});

describe("DAG 执行", () => {
  it("按拓扑顺序执行链并产出正确结果", async () => {
    const rt = runtime();
    const result = await runPipeline(rt, workflow(chainStages()), { seed: 3 });
    expect(result.manifest.status).toBe("completed");
    expect(await payload(rt.store, result.outputs["a"]!)).toBe(6);
    expect(await payload(rt.store, result.outputs["b"]!)).toBe(60);
    expect(await payload(rt.store, result.outputs["c"]!)).toBe(61);
  });

  it("检测循环依赖", async () => {
    const a = defineStage(mkStage({ id: "x", deps: [dep("y", "y", "y/1")], artifactKind: "x", artifactSchemaVersion: "x/1", exec: () => ({ status: "succeeded", output: 1, diagnostics: [] }) }));
    const b = defineStage(mkStage({ id: "y", deps: [dep("x", "x", "x/1")], artifactKind: "y", artifactSchemaVersion: "y/1", exec: () => ({ status: "succeeded", output: 1, diagnostics: [] }) }));
    await expect(runPipeline(runtime(), workflow([a, b]), { seed: 1 })).rejects.toThrow(/存在环/);
  });

  it("未知依赖报错", async () => {
    const a = defineStage(mkStage({ id: "x", deps: [dep("nope", "nope", "1")], artifactKind: "x", artifactSchemaVersion: "x/1", exec: () => ({ status: "succeeded", output: 1, diagnostics: [] }) }));
    await expect(runPipeline(runtime(), workflow([a]), { seed: 1 })).rejects.toThrow(/不存在的阶段/);
  });
});

describe("可选依赖", () => {
  const consumer = () =>
    defineStage(
      mkStage<{ extra?: number }, string>({
        id: "consumer",
        deps: [{ ...dep("extra", "extra", "extra/1"), optional: true }],
        artifactKind: "consumer",
        artifactSchemaVersion: "consumer/1",
        bind: (p) => ({ extra: p.deps["extra"] as number | undefined }),
        exec: (i) => ({ status: "succeeded", output: i.extra === undefined ? "无增强" : `增强 ${i.extra}`, diagnostics: [] }),
      })
    );
  const extra = (exec: Exec<unknown, number>) =>
    defineStage(mkStage({ id: "extra", artifactKind: "extra", artifactSchemaVersion: "extra/1", exec }));

  it("缺可选依赖的阶段照常运行", async () => {
    const rt = runtime();
    const result = await runPipeline(rt, workflow([consumer()]), { seed: 1 });
    expect(result.manifest.status).toBe("completed");
    expect(await payload(rt.store, result.outputs["consumer"]!)).toBe("无增强");
  });

  it("装配了可选依赖：与必选依赖一样，先运行它并传入产物", async () => {
    const rt = runtime();
    const result = await runPipeline(rt, workflow([consumer(), extra(() => ({ status: "succeeded", output: 7, diagnostics: [] }))]), { seed: 1 });
    expect(await payload(rt.store, result.outputs["consumer"]!)).toBe("增强 7");
  });

  it("可选依赖失败时本阶段跳过", async () => {
    const failing = extra(() => ({ status: "failed", failure: { code: "X", message: "坏了", retryable: false }, diagnostics: [] }));
    const result = await runPipeline(runtime(), workflow([consumer(), failing]), { seed: 1 });
    expect(recordOf(result, "consumer").skipReason).toBe("upstream-failure");
  });
});

describe("失败分类", () => {
  it("retry：瞬态失败一次后成功", async () => {
    let calls = 0;
    const a = defineStage(
      mkStage<number, number>({
        id: "a",
        artifactKind: "a",
        artifactSchemaVersion: "a/1",
        input: z.number(),
        output: z.number(),
        failure: { retryableCodes: [], maxAttempts: 3 },
        exec: (n) => {
          calls++;
          if (calls === 1) return { status: "failed", failure: { code: "MODEL_TRANSIENT", message: "t", retryable: true } };
          return { status: "succeeded", output: n, diagnostics: [] };
        },
      })
    );
    const result = await runPipeline(runtime(), workflow([a]), { seed: 5 });
    expect(result.manifest.status).toBe("completed");
    expect(recordOf(result, "a").attempts).toBe(2);
  });

  it("retry 耗尽后失败", async () => {
    const a = defineStage(
      mkStage<number, number>({
        id: "a",
        artifactKind: "a",
        artifactSchemaVersion: "a/1",
        failure: { retryableCodes: [], maxAttempts: 3 },
        exec: () => ({ status: "failed", failure: { code: "MODEL_TRANSIENT", message: "t", retryable: true } }),
      })
    );
    const result = await runPipeline(runtime(), workflow([a]), { seed: 5 });
    expect(result.manifest.status).toBe("failed");
    expect(recordOf(result, "a").attempts).toBe(3);
  });

  it("MODEL_CONTRACT 有界修复一次", async () => {
    let calls = 0;
    const seen: Array<unknown> = [];
    const a = defineStage(
      mkStage<number, number>({
        id: "a",
        kind: "model",
        artifactKind: "a",
        artifactSchemaVersion: "a/1",
        failure: { retryableCodes: [], maxAttempts: 1, repair: "bounded" },
        exec: (n, ctx) => {
          calls++;
          seen.push(ctx.repair);
          if (calls === 1) return { status: "failed", failure: { code: "MODEL_CONTRACT", message: "bad", retryable: false } };
          return { status: "succeeded", output: n, diagnostics: [] };
        },
      })
    );
    const result = await runPipeline(runtime(), workflow([a]), { seed: 5 });
    expect(result.manifest.status).toBe("completed");
    expect(recordOf(result, "a").repairs).toBe(1);
    expect(seen[0]).toBeUndefined();
    expect(seen[1]).toMatchObject({ failure: { code: "MODEL_CONTRACT", message: "bad" }, attempt: 1 });
  });

  it("非可重试失败阻断下游", async () => {
    const stages = chainStages({
      bExec: () => ({ status: "failed", failure: { code: "CONTRACT_X", message: "bad", retryable: false } }),
    });
    const result = await runPipeline(runtime(), workflow(stages), { seed: 3 });
    expect(result.manifest.status).toBe("failed");
    expect(recordOf(result, "b").status).toBe("failed");
    expect(recordOf(result, "c").status).toBe("skipped");
    expect(recordOf(result, "c").skipReason).toBe("upstream-failure");
  });

  it("execute 抛异常仍落 manifest", async () => {
    const rt = runtime();
    const stages = chainStages({
      bExec: () => {
        throw new Error("boom");
      },
    });
    const result = await runPipeline(rt, workflow(stages), { seed: 3 });
    expect(result.manifest.status).toBe("failed");
    expect(recordOf(result, "b").failure?.code).toBe("INTERNAL");
    expect(recordOf(result, "c").status).toBe("skipped");
    const saved = await rt.runStore.load(result.manifest.runId);
    expect(saved?.status).toBe("failed");
    expect(saved?.stageRuns.find((run) => run.stageId === "b")?.failure?.code).toBe("INTERNAL");
  });

  it("依赖读取失败仍落 manifest", async () => {
    const base = new InMemoryArtifactStore();
    const rt: PipelineRuntime = {
      store: {
        put: (envelope) => base.put(envelope),
        read: () => {
          throw new Error("read failed");
        },
      },
      runStore: new InMemoryRunStore(),
      cacheStore: new InMemoryCacheStore(),
    };
    const result = await runPipeline(rt, workflow(chainStages()), { seed: 3 });
    expect(result.manifest.status).toBe("failed");
    expect(recordOf(result, "b").failure?.code).toBe("CONTRACT_INPUT_INVALID");
    const saved = await rt.runStore.load(result.manifest.runId);
    expect(saved?.stageRuns.find((run) => run.stageId === "b")?.status).toBe("failed");
  });

  it("产物写入失败仍落 manifest", async () => {
    const base = new InMemoryArtifactStore();
    const rt: PipelineRuntime = {
      store: {
        put: () => {
          throw new Error("disk full");
        },
        read: (ref) => base.read(ref),
      },
      runStore: new InMemoryRunStore(),
      cacheStore: new InMemoryCacheStore(),
    };
    const result = await runPipeline(rt, workflow(chainStages()), { seed: 3 });
    expect(result.manifest.status).toBe("failed");
    expect(recordOf(result, "a").failure?.code).toBe("INTERNAL");
    const saved = await rt.runStore.load(result.manifest.runId);
    expect(saved?.stageRuns.find((run) => run.stageId === "a")?.status).toBe("failed");
  });

  it("缓存读写失败不让阶段失败", async () => {
    const rt: PipelineRuntime = {
      store: new InMemoryArtifactStore(),
      runStore: new InMemoryRunStore(),
      cacheStore: {
        async get() {
          throw new Error("cache read");
        },
        async set() {
          throw new Error("cache write");
        },
      },
    };
    const result = await runPipeline(rt, workflow(chainStages()), { seed: 3 });
    expect(result.manifest.status).toBe("completed");
    expect(recordOf(result, "a").status).toBe("succeeded");
  });

  it("取消信号透传到阶段，阶段返回 CANCELLED", async () => {
    const controller = new AbortController();
    let started = false;
    const stage = defineStage(
      mkStage<number, number>({
        id: "a",
        artifactKind: "a",
        artifactSchemaVersion: "a/1",
        exec: (_n, ctx) =>
          new Promise<StageOutcome<number>>((resolve) => {
            started = true;
            ctx.signal?.addEventListener(
              "abort",
              () => resolve({ status: "failed", failure: { code: "CANCELLED", message: "cancelled", retryable: false } }),
              { once: true }
            );
          }),
      })
    );
    const pending = runPipeline(runtime(), workflow([stage]), { seed: 1, signal: controller.signal });
    setTimeout(() => controller.abort(), 10);
    const result = await pending;
    expect(started).toBe(true);
    expect(recordOf(result, "a").failure?.code).toBe("CANCELLED");
    expect(result.manifest.status).toBe("cancelled");
  });

  it("阶段 CANCELLED 记为 cancelled", async () => {
    const stage = defineStage(
      mkStage<number, number>({
        id: "a",
        artifactKind: "a",
        artifactSchemaVersion: "a/1",
        exec: () => ({ status: "failed", failure: { code: "CANCELLED", message: "cancelled", retryable: false } }),
      })
    );
    const result = await runPipeline(runtime(), workflow([stage]), { seed: 1 });
    expect(result.manifest.status).toBe("cancelled");
  });
});

describe("缓存 / 重跑 / 恢复", () => {
  it("content 缓存：同输入第二次运行全部命中跳过", async () => {
    const rt = runtime();
    const stages = chainStages();
    await runPipeline(rt, workflow(stages), { seed: 3 });
    const second = await runPipeline(rt, workflow(stages), { seed: 3 });
    expect(recordOf(second, "a").status).toBe("skipped");
    expect(recordOf(second, "b").status).toBe("skipped");
    expect(recordOf(second, "c").status).toBe("skipped");
    expect(second.manifest.status).toBe("completed");
  });

  it("种子变化让 seeded 及下游重跑", async () => {
    const rt = runtime();
    const stages = chainStages();
    await runPipeline(rt, workflow(stages), { seed: 3 });
    const second = await runPipeline(rt, workflow(stages), { seed: 4 });
    expect(recordOf(second, "a").status).toBe("succeeded");
    expect(recordOf(second, "b").status).toBe("succeeded");
    expect(recordOf(second, "c").status).toBe("succeeded");
  });

  it("cacheExtras 变化使缓存失效", async () => {
    const rt = runtime();
    let model = "m1";
    const a = defineStage(
      mkStage<number, number>({
        id: "a",
        artifactKind: "a",
        artifactSchemaVersion: "a/1",
        cache: { mode: "content", keyParts: [] },
        cacheExtras: () => ({ model, promptVersion: "1" }),
        exec: (n) => ({ status: "succeeded", output: n, diagnostics: [] }),
      })
    );
    await runPipeline(rt, workflow([a]), { seed: 5 });
    model = "m2";
    const second = await runPipeline(rt, workflow([a]), { seed: 5 });
    // 换 model 后缓存键变化 → 重新执行，而非 skipped。
    expect(recordOf(second, "a").status).toBe("succeeded");
  });

  it("强制重跑，输出相同仍命中缓存", async () => {
    const rt = runtime();
    const stages = chainStages();
    await runPipeline(rt, workflow(stages), { seed: 3 });
    const second = await runPipeline(rt, workflow(stages), { seed: 3, rerunStageIds: ["b"] });
    expect(recordOf(second, "a").status).toBe("skipped");
    expect(recordOf(second, "b").status).toBe("succeeded");
    expect(recordOf(second, "c").status).toBe("skipped");
  });

  it("rerunFrom 强制该阶段及全部下游", async () => {
    const rt = runtime();
    const stages = chainStages();
    await runPipeline(rt, workflow(stages), { seed: 3 });
    const second = await runPipeline(rt, workflow(stages), { seed: 3, rerunFrom: "b" });
    expect(recordOf(second, "a").status).toBe("skipped");
    expect(recordOf(second, "b").status).toBe("succeeded");
    expect(recordOf(second, "c").status).toBe("succeeded");
  });

  it("resume 复用阶段并保留原 id", async () => {
    const rt = runtime();
    const stages = chainStages();
    const first = await runPipeline(rt, workflow(stages), { seed: 3, runId: "run-1" });
    const resumed = await runPipeline(rt, workflow(stages), { seed: 3, runId: "run-2", resumeRunId: "run-1" });
    const aRec = recordOf(resumed, "a");
    expect(aRec.status).toBe("skipped");
    expect(aRec.skippedSourceStageRunId).toBe(recordOf(first, "a").stageRunId);
    expect(await payload(rt.store, resumed.outputs["c"]!)).toBe(61);
  });

  it("resume 空缓存也复用上次产物", async () => {
    const rt = runtime();
    const calls: string[] = [];
    const stages = chainStages({
      aExec: (n) => (calls.push("a"), { status: "succeeded", output: n * 2, diagnostics: [] }),
      bExec: (i) => (calls.push("b"), { status: "succeeded", output: i.a * 10, diagnostics: [] }),
      cExec: (i) => (calls.push("c"), { status: "succeeded", output: i.b + 1, diagnostics: [] }),
    });
    await runPipeline(rt, workflow(stages), { seed: 3, runId: "run-1" });
    calls.length = 0;
    const fresh = { ...rt, cacheStore: new InMemoryCacheStore() };
    const resumed = await runPipeline(fresh, workflow(stages), { seed: 3, runId: "run-2", resumeRunId: "run-1", rerunFrom: "c" });
    expect(calls).toEqual(["c"]);
    expect(recordOf(resumed, "a")).toMatchObject({ status: "skipped", skipReason: "resume" });
    expect(recordOf(resumed, "b")).toMatchObject({ status: "skipped", skipReason: "resume" });
    expect(await payload(rt.store, resumed.outputs["c"]!)).toBe(61);
  });

  it("上游输出变化时下游重新执行", async () => {
    const rt = runtime();
    let factor = 2;
    const calls: string[] = [];
    const stages = chainStages({
      aExec: (n) => (calls.push("a"), { status: "succeeded", output: n * factor, diagnostics: [] }),
      cExec: (i) => (calls.push("c"), { status: "succeeded", output: i.b + 1, diagnostics: [] }),
    });
    await runPipeline(rt, workflow(stages), { seed: 3, runId: "run-1" });
    calls.length = 0;
    factor = 3;
    const fresh = { ...rt, cacheStore: new InMemoryCacheStore() };
    const resumed = await runPipeline(fresh, workflow(stages), { seed: 3, runId: "run-2", resumeRunId: "run-1", rerunStageIds: ["a"] });
    expect(calls).toEqual(["a", "c"]);
    expect(await payload(rt.store, resumed.outputs["c"]!)).toBe(91);
  });

  it("resume 重跑版本变化的阶段", async () => {
    const calls: string[] = [];
    const stagesWith = (impl: string): StageNode[] => [
      defineStage(
        mkStage<number, number>({
          id: "m",
          kind: "model",
          implementationVersion: impl,
          artifactKind: "m",
          artifactSchemaVersion: "m/1",
          exec: (n) => (calls.push("m"), { status: "succeeded", output: n * 2, diagnostics: [] }),
        })
      ),
      defineStage(
        mkStage<{ m: number }, number>({
          id: "p",
          implementationVersion: impl,
          deps: [dep("m", "m", "m/1")],
          artifactKind: "p",
          artifactSchemaVersion: "p/1",
          bind: (ports) => ({ m: ports.deps["m"] as number }),
          exec: (i) => (calls.push("p"), { status: "succeeded", output: i.m + 1, diagnostics: [] }),
        })
      ),
    ];
    const rt = runtime();
    await runPipeline(rt, workflow(stagesWith("1")), { seed: 3, runId: "run-1" });

    calls.length = 0;
    await runPipeline({ ...rt, cacheStore: new InMemoryCacheStore() }, workflow(stagesWith("2")), { seed: 3, runId: "run-2", resumeRunId: "run-1" });
    expect(calls).toEqual(["m", "p"]);

    calls.length = 0;
    await runPipeline({ ...rt, cacheStore: new InMemoryCacheStore() }, workflow(stagesWith("2")), {
      seed: 3,
      runId: "run-3",
      resumeRunId: "run-1",
      reuseModelOutputs: true,
    });
    // model 阶段沿用旧产物；pure 阶段实现版本变化仍重跑。
    expect(calls).toEqual(["p"]);
  });

  it("rerunPureStages 强制重跑确定性阶段", async () => {
    const calls: string[] = [];
    const stages: StageNode[] = [
      defineStage(
        mkStage<number, number>({
          id: "m",
          kind: "model",
          implementationVersion: "1",
          artifactKind: "m",
          artifactSchemaVersion: "m/1",
          exec: (n) => (calls.push("m"), { status: "succeeded", output: n * 2, diagnostics: [] }),
        })
      ),
      defineStage(
        mkStage<{ m: number }, number>({
          id: "p",
          implementationVersion: "1",
          deps: [dep("m", "m", "m/1")],
          artifactKind: "p",
          artifactSchemaVersion: "p/1",
          bind: (ports) => ({ m: ports.deps["m"] as number }),
          exec: (i) => (calls.push("p"), { status: "succeeded", output: i.m + 1, diagnostics: [] }),
        })
      ),
    ];
    const rt = runtime();
    await runPipeline(rt, workflow(stages), { seed: 3, runId: "run-1" });
    calls.length = 0;
    await runPipeline({ ...rt, cacheStore: new InMemoryCacheStore() }, workflow(stages), {
      seed: 3,
      runId: "run-1",
      resumeRunId: "run-1",
      reuseModelOutputs: true,
      rerunPureStages: true,
    });
    expect(calls).toEqual(["p"]);
  });

  it("model 阶段仍复用录音", async () => {
    const calls: string[] = [];
    const stagesWith = (offset: number): StageNode[] => [
      defineStage(
        mkStage<number, number>({
          id: "p1",
          artifactKind: "p1",
          artifactSchemaVersion: "p1/1",
          exec: (n) => (calls.push("p1"), { status: "succeeded", output: n + offset, diagnostics: [] }),
        })
      ),
      defineStage(
        mkStage<{ p1: number }, number>({
          id: "m",
          kind: "model",
          deps: [dep("p1", "p1", "p1/1")],
          artifactKind: "m",
          artifactSchemaVersion: "m/1",
          bind: (ports) => ({ p1: ports.deps["p1"] as number }),
          exec: (i) => (calls.push("m"), { status: "succeeded", output: i.p1 * 10, diagnostics: [] }),
        })
      ),
    ];
    const rt = runtime();
    await runPipeline(rt, workflow(stagesWith(0)), { seed: 3, runId: "run-1" });
    calls.length = 0;
    const result = await runPipeline({ ...rt, cacheStore: new InMemoryCacheStore() }, workflow(stagesWith(1)), {
      seed: 3,
      runId: "run-2",
      resumeRunId: "run-1",
      reuseModelOutputs: true,
      rerunPureStages: true,
    });
    expect(calls).toEqual(["p1"]);
    expect((await rt.store.read(result.outputs["m"]!)).payload).toBe(30);
  });

  it("指定阶段落底层，其余只进内存", async () => {
    const durable = new InMemoryArtifactStore();
    const store = new PartitionedArtifactStore(durable, new Set(["model"]));
    const kept = await store.put({ kind: "k", schemaVersion: "k/1", payload: { a: 1 }, producer: { stageId: "model" } } as never);
    const temp = await store.put({ kind: "k", schemaVersion: "k/1", payload: { a: 2 }, producer: { stageId: "compile" } } as never);
    expect((await durable.read(kept)).payload).toEqual({ a: 1 });
    await expect(durable.read(temp)).rejects.toThrow(/ARTIFACT_NOT_FOUND/);
    expect((await store.read(temp)).payload).toEqual({ a: 2 });
  });

  it("叠加存储只把新写入留在内存", async () => {
    const base = new InMemoryArtifactStore();
    const ref = await base.put({ kind: "k", schemaVersion: "k/1", payload: { a: 1 }, producer: { stageId: "s" } } as never);
    const overlay = new OverlayArtifactStore(base);
    expect((await overlay.read(ref)).payload).toEqual({ a: 1 });
    const fresh = await overlay.put({ kind: "k", schemaVersion: "k/1", payload: { a: 2 }, producer: { stageId: "s" } } as never);
    expect((await overlay.read(fresh)).payload).toEqual({ a: 2 });
    await expect(base.read(fresh)).rejects.toThrow(/ARTIFACT_NOT_FOUND/);
    const runs = new InMemoryRunStore();
    await runs.save({ runId: "r", stageRuns: [] } as never);
    const overlayRuns = new OverlayRunStore(runs);
    await overlayRuns.save({ runId: "r", stageRuns: [{}] } as never);
    expect(((await runs.load("r")) as unknown as { stageRuns: unknown[] }).stageRuns).toEqual([]);
    expect(((await overlayRuns.load("r")) as unknown as { stageRuns: unknown[] }).stageRuns).toHaveLength(1);
  });

  it("workflowVersion 不一致时拒绝恢复", async () => {
    const rt = runtime();
    const stages = chainStages();
    await runPipeline(rt, workflow(stages, "1"), { seed: 3, runId: "run-1" });
    await expect(
      runPipeline(rt, workflow(stages, "2"), { seed: 3, resumeRunId: "run-1" })
    ).rejects.toThrow(/不一致/);
  });

  it("同 payload 同 contentHash", () => {
    expect(contentHash({ a: 1, b: [1, 2] })).toBe(contentHash({ b: [1, 2], a: 1 }));
    expect(contentHash({ a: 1 })).not.toBe(contentHash({ a: 2 }));
  });
});

describe("阶段计时：每个阶段前后各取一次时钟", () => {
  it("阶段按顺序执行，createdAt 取开始", async () => {
    let tick = 0;
    const rt: PipelineRuntime = { ...runtime(), now: () => new Date(Date.UTC(2026, 0, 1) + (tick += 10)) };
    const a = mkStage({ id: "a", artifactKind: "a", artifactSchemaVersion: "a/1", exec: () => ({ status: "succeeded", output: 1, diagnostics: [] }) });
    const b = mkStage({
      id: "b",
      deps: [dep("a", "a", "a/1")],
      artifactKind: "b",
      artifactSchemaVersion: "b/1",
      bind: (p) => p.deps["a"],
      exec: () => ({ status: "succeeded", output: 2, diagnostics: [] }),
    });
    const wf: WorkflowDefinition = { id: "wf", version: "1", stages: [a, b] as StageNode[] };
    const { manifest } = await runPipeline(rt, wf, { seed: {}, runId: "r" });
    const [ra, rb] = manifest.stageRuns;
    expect(Date.parse(ra!.completedAt!)).toBeGreaterThan(Date.parse(ra!.startedAt));
    expect(Date.parse(rb!.startedAt)).toBeGreaterThanOrEqual(Date.parse(ra!.completedAt!));
    expect(Date.parse(manifest.createdAt)).toBeLessThan(Date.parse(ra!.startedAt));
    expect(Date.parse(manifest.updatedAt)).toBeGreaterThan(Date.parse(rb!.completedAt!));
  });
});
