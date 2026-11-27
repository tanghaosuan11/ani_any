import type { ArtifactGraph, Command, CommandContext, CommandResult, EditHistoryEntry } from "@aniany/debug-contracts";
import type { ArtifactRef } from "@aniany/contracts";
import { diffGraphs, diffValues, graphToView, traceNode, type Change } from "@aniany/debug-core";
import { revertStagePayloadTo, stageHistory } from "../lib/debug/edit-payload";
import { isSafeRunId } from "../lib/run-history";
import { verifyFixture, verifyFixtures } from "./fixtures";

type Args = Record<string, unknown>;

function stringArg(args: Args, name: string): string {
  const value = args[name];
  if (typeof value !== "string" || value.length === 0) throw new Error(`缺少参数 ${name}`);
  return value;
}

function runIdOf(ctx: CommandContext, args: Args): string {
  return typeof args.runId === "string" ? args.runId : (ctx.runId ?? "");
}

/** 系统命令：UI 命令面板与 agent 共用，全部走 source，不碰 HTTP/DOM。 */
export function createCommands(): Command[] {
  return [
    {
      id: "graph.read",
      title: "读取产物图",
      description: "读取一个 run 的产物图（不含 payload）",
      args: [{ name: "runId", kind: "string", required: true }],
      enabled: () => true,
      run: async (ctx, args) => ({ ok: true, value: graphToView(await ctx.source.graph(stringArg(args, "runId"))) }),
    },
    {
      id: "artifact.read",
      title: "读取产物",
      description: "按 stageId 读取一个 run 的产物 envelope",
      args: [
        { name: "runId", kind: "string", required: true },
        { name: "stageId", kind: "string", required: true },
      ],
      enabled: () => true,
      run: async (ctx, args) => {
        const runId = stringArg(args, "runId");
        const graph = await ctx.source.graph(runId);
        const node = graph.byStage.get(stringArg(args, "stageId"));
        if (!node) return { ok: false, error: `阶段没有产物：${stringArg(args, "stageId")}` };
        return { ok: true, value: await ctx.source.read(runId, node.ref) };
      },
    },
    {
      id: "trace.node",
      title: "节点溯源",
      description: "从 compile 节点回溯到 source",
      args: [
        { name: "runId", kind: "string", required: true },
        { name: "nodeId", kind: "string", required: true },
      ],
      enabled: () => true,
      run: async (ctx, args) => {
        const runId = stringArg(args, "runId");
        const graph = await ctx.source.graph(runId);
        const trace = await traceNode(graph, (ref) => ctx.source.read(runId, ref), stringArg(args, "nodeId"));
        return { ok: true, value: trace };
      },
    },
    {
      id: "diff.runs",
      title: "对比两个 run",
      description: "按阶段比较两个 run 的产物 hash",
      args: [
        { name: "a", kind: "string", required: true },
        { name: "b", kind: "string", required: true },
      ],
      enabled: () => true,
      run: async (ctx, args) => {
        const [left, right] = await Promise.all([ctx.source.graph(stringArg(args, "a")), ctx.source.graph(stringArg(args, "b"))]);
        return { ok: true, value: diffGraphs(left, right) };
      },
    },
    {
      id: "stage.edit",
      title: "编辑阶段产物",
      args: [
        { name: "runId", kind: "string", required: true },
        { name: "stageId", kind: "string", required: true },
        { name: "payload", kind: "json", required: true },
        { name: "force", kind: "boolean" },
      ],
      enabled: (ctx) => "updatePayload" in ctx.source,
      run: async (ctx, args) => {
        if (!("updatePayload" in ctx.source)) return { ok: false, error: "来源不可写" };
        const result = await ctx.source.updatePayload(runIdOf(ctx, args), stringArg(args, "stageId"), args.payload, {
          ...(args.force === true ? { force: true } : {}),
        });
        return result.ok ? { ok: true, value: result } : { ok: false, error: result.error };
      },
    },
    {
      id: "stage.revert",
      title: "撤销阶段编辑",
      args: [
        { name: "runId", kind: "string", required: true },
        { name: "stageId", kind: "string", required: true },
      ],
      enabled: (ctx) => "revert" in ctx.source,
      run: async (ctx, args) => {
        if (!("revert" in ctx.source)) return { ok: false, error: "来源不可写" };
        const result = await ctx.source.revert(runIdOf(ctx, args), stringArg(args, "stageId"));
        return result.ok ? { ok: true, value: result } : { ok: false, error: result.error };
      },
    },
    {
      id: "stage.impact",
      title: "编辑影响范围",
      args: [
        { name: "runId", kind: "string", required: true },
        { name: "stageId", kind: "string", required: true },
      ],
      enabled: (ctx) => "impact" in ctx.source,
      run: async (ctx, args) => {
        if (!("impact" in ctx.source)) return { ok: false, error: "来源不可用" };
        return { ok: true, value: await ctx.source.impact(runIdOf(ctx, args), stringArg(args, "stageId")) };
      },
    },
    {
      id: "run.recompute",
      title: "重算运行",
      args: [
        { name: "runId", kind: "string", required: true },
        { name: "from", kind: "string" },
      ],
      enabled: (ctx) => "recompute" in ctx.source,
      run: async (ctx, args) => {
        if (!("recompute" in ctx.source)) return { ok: false, error: "来源不可写" };
        const from = typeof args.from === "string" && args.from.length > 0 ? args.from : undefined;
        return { ok: true, value: await ctx.source.recompute(runIdOf(ctx, args), { ...(from ? { from } : {}) }) };
      },
    },
    {
      id: "run.recall",
      title: "重调阶段模型",
      args: [
        { name: "runId", kind: "string", required: true },
        { name: "stageId", kind: "string", required: true },
      ],
      enabled: (ctx) => "recall" in ctx.source,
      run: async (ctx, args) => {
        if (!("recall" in ctx.source)) return { ok: false, error: "来源不可写" };
        return { ok: true, value: await ctx.source.recall(runIdOf(ctx, args), stringArg(args, "stageId")) };
      },
    },
    {
      id: "run.freeze",
      title: "冻结为回归 fixture",
      args: [{ name: "runId", kind: "string", required: true }],
      enabled: (ctx) => "freeze" in ctx.source,
      run: async (ctx, args) => {
        if (!("freeze" in ctx.source)) return { ok: false, error: "来源不可写" };
        return { ok: true, value: await ctx.source.freeze(runIdOf(ctx, args)) };
      },
    },
    {
      id: "artifact.diff",
      title: "对比两个产物",
      description: "按 ref 读两个 envelope，列出叶子级变化（用于 pin 锚点对比）",
      args: [
        { name: "aRunId", kind: "string", required: true },
        { name: "aRef", kind: "json", required: true },
        { name: "bRunId", kind: "string", required: true },
        { name: "bRef", kind: "json", required: true },
      ],
      enabled: () => true,
      run: async (ctx, args) => {
        const aRef = args.aRef as ArtifactRef | undefined;
        const bRef = args.bRef as ArtifactRef | undefined;
        if (!aRef?.contentHash || !bRef?.contentHash) return { ok: false, error: "缺少产物 ref" };
        const [a, b] = await Promise.all([
          ctx.source.read(stringArg(args, "aRunId"), aRef),
          ctx.source.read(stringArg(args, "bRunId"), bRef),
        ]);
        const changes: Change[] = [];
        diffValues(a.payload, b.payload, "", changes);
        return { ok: true, value: { a: aRef.contentHash, b: bRef.contentHash, changes } };
      },
    },
    {
      id: "stage.history",
      title: "编辑历史",
      args: [
        { name: "runId", kind: "string", required: true },
        { name: "stageId", kind: "string", required: true },
      ],
      enabled: () => true,
      run: async (ctx, args) => ({
        ok: true,
        value: stageHistory(stringArg(args, "runId"), stringArg(args, "stageId")) as EditHistoryEntry[],
      }),
    },
    {
      id: "stage.revertTo",
      title: "回滚到某次编辑前",
      args: [
        { name: "runId", kind: "string", required: true },
        { name: "stageId", kind: "string", required: true },
        { name: "index", kind: "number", required: true },
      ],
      enabled: (ctx) => "updatePayload" in ctx.source,
      run: async (ctx, args) => {
        const result = await revertStagePayloadTo(stringArg(args, "runId"), stringArg(args, "stageId"), Number(args.index));
        return result.ok ? { ok: true, value: result } : { ok: false, error: result.error };
      },
    },
    {
      id: "fixtures.verify",
      title: "验证全部 fixture",
      description: "逐个按当前代码现算冻结运行，对比阶段产物 hash（可能较慢）",
      args: [],
      enabled: () => true,
      run: async () => ({ ok: true, value: await verifyFixtures() }),
    },
    {
      id: "fixtures.verifyOne",
      title: "验证单个 fixture",
      description: "只现算一个冻结运行；UI 用它分条执行，拿到进度并支持取消",
      args: [{ name: "runId", kind: "string", required: true }],
      enabled: () => true,
      run: async (_ctx, args) => {
        const runId = stringArg(args, "runId");
        if (!isSafeRunId(runId)) return { ok: false, error: `runId 不合法：${runId}` };
        return { ok: true, value: await verifyFixture(runId) };
      },
    },
    {
      id: "run.offline",
      title: "离线试跑",
      args: [{ name: "question", kind: "string", required: true }],
      enabled: (ctx) => "offline" in ctx.source,
      run: async (ctx, args) => {
        if (!("offline" in ctx.source)) return { ok: false, error: "来源不可写" };
        return { ok: true, value: await ctx.source.offline(stringArg(args, "question")) };
      },
    },
  ];
}

export type { CommandResult };
