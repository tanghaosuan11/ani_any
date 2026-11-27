import type { IncomingMessage, ServerResponse } from "node:http";
import type { Command } from "@aniany/debug-contracts";
import type { FileRunSource } from "./sources/file-run";
import type { FixtureSource } from "./sources/fixture";
import type { EventHub } from "./events";
import type { VisualDiffer } from "../lib/debug/visual-diff";
import { isSafeRunId } from "../lib/run-history";
import { runDiagnosis } from "../lib/debug/diagnosis";
import { runEditHistory } from "../lib/debug/edit-payload";
import { graphToView } from "@aniany/debug-core";
import { HttpError, decodeRunId, decodeStageId, readBody, sendJson } from "./http";
import { searchAllRuns, searchRun } from "./search";

export interface RouteContext {
  source: FileRunSource;
  fixtureSource: FixtureSource;
  differ: VisualDiffer;
  events: EventHub;
  html(): string;
  commands: ReadonlyMap<string, Command>;
}

/** 查询类端点的来源选择：默认 ai-runs，`?source=fixture` 切到冻结 fixture。 */
function sourceOf(ctx: RouteContext, url: URL): FileRunSource | FixtureSource {
  return url.searchParams.get("source") === "fixture" ? ctx.fixtureSource : ctx.source;
}

type Handler = (ctx: RouteContext, req: IncomingMessage, res: ServerResponse, url: URL, match: RegExpMatchArray) => Promise<void> | void;

interface Route {
  method: "GET" | "POST";
  pattern: RegExp;
  handle: Handler;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function numberParam(url: URL, name: string): number | undefined {
  const raw = url.searchParams.get(name);
  if (raw === null || raw.trim() === "") return undefined;
  const value = Number(raw);
  return Number.isFinite(value) ? value : undefined;
}

const routes: Route[] = [
  {
    method: "GET",
    pattern: /^\/$/,
    handle: (ctx, _req, res) => {
      res.writeHead(200, { "Content-Type": "text/html; charset=utf-8" });
      res.end(ctx.html());
    },
  },
  {
    method: "GET",
    pattern: /^\/api\/watch$/,
    handle: (ctx, req, res) => ctx.events.attachLegacy(req, res),
  },
  {
    method: "GET",
    pattern: /^\/api\/events$/,
    handle: (ctx, req, res) => ctx.events.attach(req, res),
  },
  {
    method: "GET",
    pattern: /^\/api\/runs$/,
    handle: async (ctx, _req, res, url) => sendJson(res, 200, await sourceOf(ctx, url).listRuns()),
  },
  {
    method: "GET",
    pattern: /^\/api\/runs\/([^/]+)\/playable$/,
    handle: async (ctx, _req, res, url, match) => {
      const runId = decodeRunId(match[1]!);
      sendJson(res, 200, { playable: await sourceOf(ctx, url).playable(runId) });
    },
  },
  {
    method: "GET",
    pattern: /^\/api\/search$/,
    handle: async (ctx, _req, res, url) => {
      const query = (url.searchParams.get("q") ?? "").trim().toLowerCase();
      const deep = url.searchParams.get("deep") === "1";
      sendJson(res, 200, await searchAllRuns(sourceOf(ctx, url).debug, query, deep));
    },
  },
  {
    method: "GET",
    pattern: /^\/api\/runs\/([^/]+)\/search$/,
    handle: async (ctx, _req, res, url, match) => {
      const runId = decodeRunId(match[1]!);
      const query = (url.searchParams.get("q") ?? "").trim().toLowerCase();
      sendJson(res, 200, await searchRun(sourceOf(ctx, url).debug, runId, query));
    },
  },
  {
    method: "GET",
    pattern: /^\/api\/runs\/([^/]+)\/frame$/,
    handle: async (ctx, _req, res, url, match) => {
      const runId = decodeRunId(match[1]!);
      const playable = await sourceOf(ctx, url).playable(runId);
      if (!playable) throw new HttpError(404, "这条 run 没有可播放产物");
      const at = numberParam(url, "t");
      const buffer = await ctx.differ.frame(playable, { ...(at !== undefined && at >= 0 ? { at: Math.round(at) } : {}) });
      res.writeHead(200, { "Content-Type": "image/png", "Cache-Control": "no-store" });
      res.end(buffer);
    },
  },
  {
    method: "GET",
    pattern: /^\/api\/runs\/([^/]+)\/trace$/,
    handle: async (ctx, _req, res, url, match) => {
      const runId = decodeRunId(match[1]!);
      const nodeId = url.searchParams.get("nodeId");
      if (!nodeId) throw new HttpError(400, "缺少 nodeId");
      sendJson(res, 200, await sourceOf(ctx, url).debug.trace(runId, nodeId, { refresh: url.searchParams.has("refresh") }));
    },
  },
  {
    method: "GET",
    pattern: /^\/api\/graph$/,
    handle: async (ctx, _req, res, url) => {
      const runId = decodeRunId(url.searchParams.get("run") ?? "");
      sendJson(res, 200, graphToView(await sourceOf(ctx, url).graph(runId)));
    },
  },
  {
    method: "GET",
    pattern: /^\/api\/commands$/,
    handle: (ctx, _req, res) => {
      sendJson(
        res,
        200,
        [...ctx.commands.values()].map((command) => ({
          id: command.id,
          title: command.title,
          ...(command.description ? { description: command.description } : {}),
          args: command.args,
        }))
      );
    },
  },
  {
    method: "POST",
    pattern: /^\/api\/commands\/([^/]+)$/,
    handle: async (ctx, req, res, _url, match) => {
      const command = ctx.commands.get(decodeURIComponent(match[1]!));
      if (!command) throw new HttpError(404, `未知命令：${match[1]}`);
      const body = (await readBody(req)) as { args?: unknown };
      const args = isRecord(body.args) ? body.args : isRecord(body) ? body : {};
      const result = await command.run({ source: ctx.source }, args);
      sendJson(res, 200, result);
    },
  },
  {
    method: "POST",
    pattern: /^\/api\/runs\/([^/]+)\/stages\/([^/]+)\/payload$/,
    handle: async (ctx, req, res, _url, match) => {
      const runId = decodeRunId(match[1]!);
      const stageId = decodeStageId(match[2]!);
      const body = (await readBody(req)) as { payload?: unknown; force?: unknown };
      if (!("payload" in body)) throw new HttpError(400, "缺少 payload");
      const result = await ctx.source.updatePayload(runId, stageId, body.payload, { force: body.force === true });
      ctx.source.debug.invalidate(runId);
      sendJson(res, 200, result);
    },
  },
  {
    method: "GET",
    pattern: /^\/api\/runs\/([^/]+)\/stages\/([^/]+)\/impact$/,
    handle: async (ctx, _req, res, _url, match) => {
      const runId = decodeRunId(match[1]!);
      const stageId = decodeStageId(match[2]!);
      sendJson(res, 200, await ctx.source.impact(runId, stageId));
    },
  },
  {
    method: "POST",
    pattern: /^\/api\/runs\/([^/]+)\/stages\/([^/]+)\/revert$/,
    handle: async (ctx, _req, res, _url, match) => {
      const runId = decodeRunId(match[1]!);
      const stageId = decodeStageId(match[2]!);
      const result = await ctx.source.revert(runId, stageId);
      ctx.source.debug.invalidate(runId);
      sendJson(res, 200, result);
    },
  },
  {
    method: "POST",
    pattern: /^\/api\/runs\/([^/]+)\/stages\/([^/]+)\/recall$/,
    handle: async (ctx, _req, res, _url, match) => {
      const runId = decodeRunId(match[1]!);
      const stageId = decodeStageId(match[2]!);
      sendJson(res, 200, await ctx.source.recall(runId, stageId));
    },
  },
  {
    method: "GET",
    pattern: /^\/api\/runs\/([^/]+)\/stages\/([^/]+)$/,
    handle: async (ctx, _req, res, url, match) => {
      const runId = decodeRunId(match[1]!);
      const stageId = decodeStageId(match[2]!);
      sendJson(res, 200, await sourceOf(ctx, url).debug.stage(runId, stageId, { refresh: url.searchParams.has("refresh") }));
    },
  },
  {
    method: "GET",
    pattern: /^\/api\/runs\/([^/]+)\/diagnosis$/,
    handle: async (ctx, _req, res, url, match) => {
      const runId = decodeRunId(match[1]!);
      sendJson(res, 200, await runDiagnosis(sourceOf(ctx, url), runId));
    },
  },
  {
    method: "GET",
    pattern: /^\/api\/runs\/([^/]+)\/edits$/,
    handle: async (ctx, _req, res, url, match) => {
      const runId = decodeRunId(match[1]!);
      sendJson(res, 200, sourceOf(ctx, url).kind === "run" ? runEditHistory(runId) : []);
    },
  },
  {
    method: "GET",
    pattern: /^\/api\/runs\/([^/]+)$/,
    handle: async (ctx, _req, res, url, match) => {
      const runId = decodeRunId(match[1]!);
      sendJson(res, 200, await sourceOf(ctx, url).debug.open(runId, { refresh: url.searchParams.has("refresh") }));
    },
  },
  {
    method: "GET",
    pattern: /^\/api\/diff$/,
    handle: async (ctx, _req, res, url) => {
      const a = url.searchParams.get("a");
      const b = url.searchParams.get("b");
      if (!a || !b) throw new HttpError(400, "缺少 a / b");
      sendJson(res, 200, await sourceOf(ctx, url).debug.diff(decodeRunId(a), decodeRunId(b)));
    },
  },
  {
    method: "GET",
    pattern: /^\/api\/visual-diff$/,
    handle: async (ctx, _req, res, url) => {
      const a = url.searchParams.get("a");
      const b = url.searchParams.get("b");
      if (!a || !b) throw new HttpError(400, "缺少 a / b");
      const before = await sourceOf(ctx, url).playable(decodeRunId(a));
      const after = await sourceOf(ctx, url).playable(decodeRunId(b));
      if (!before || !after) throw new HttpError(404, "其中一条 run 没有可播放产物");
      const at = numberParam(url, "t");
      const width = Number(url.searchParams.get("w"));
      const height = Number(url.searchParams.get("h"));
      const theme = url.searchParams.get("theme") ?? undefined;
      sendJson(
        res,
        200,
        await ctx.differ.compare(before, after, {
          ...(at !== undefined && at >= 0 ? { at } : {}),
          ...(Number.isFinite(width) && width > 0 && Number.isFinite(height) && height > 0 ? { viewport: { width, height } } : {}),
          ...(theme ? { theme } : {}),
        })
      );
    },
  },
  {
    method: "POST",
    pattern: /^\/api\/rerun$/,
    handle: async (ctx, req, res) => {
      const body = (await readBody(req)) as { runId?: unknown; from?: unknown };
      if (typeof body.runId !== "string" || !isSafeRunId(body.runId)) throw new HttpError(400, "缺少合法 runId");
      const from = typeof body.from === "string" && /^[a-z][a-z0-9-]*$/.test(body.from) ? body.from : undefined;
      const result = await ctx.source.recompute(body.runId, { ...(from ? { from } : {}) });
      ctx.source.debug.invalidate(body.runId);
      sendJson(res, 200, result);
    },
  },
  {
    method: "POST",
    pattern: /^\/api\/offline$/,
    handle: async (ctx, req, res) => {
      const body = (await readBody(req)) as { question?: unknown };
      const question = typeof body.question === "string" ? body.question.slice(0, 2000) : "";
      sendJson(res, 200, await ctx.source.offline(question));
    },
  },
  {
    method: "POST",
    pattern: /^\/api\/freeze$/,
    handle: async (ctx, req, res) => {
      const body = (await readBody(req)) as { runId?: unknown };
      if (typeof body.runId !== "string" || !isSafeRunId(body.runId)) throw new HttpError(400, "缺少合法 runId");
      sendJson(res, 200, await ctx.source.freeze(body.runId));
    },
  },
];

export async function handleRequest(req: IncomingMessage, res: ServerResponse, ctx: RouteContext): Promise<void> {
  const url = new URL(req.url ?? "/", "http://localhost");
  for (const route of routes) {
    if (route.method !== req.method) continue;
    const match = url.pathname.match(route.pattern);
    if (!match) continue;
    await route.handle(ctx, req, res, url, match);
    return;
  }
  throw new HttpError(404, "未知接口");
}
