import { createReadStream, existsSync } from "node:fs";
import type { IncomingMessage, ServerResponse } from "node:http";
import { resolve, sep } from "node:path";
import { defineConfig, type Plugin, type ViteDevServer } from "vite";
import { loadDotEnv } from "../../scripts/lib/env";
import { prepareRunAudio, resolveAudioConfig } from "../../scripts/lib/lesson-audio";
import { isSafeRunId, listAnswerRuns, listPlayableRuns, readRunAnswer, readRunPlayable, runAccess, runDir } from "../../scripts/lib/run-history";

const repoRoot = resolve(import.meta.dirname, "../..");
const runsDir = resolve(repoRoot, "ai-runs");
loadDotEnv(resolve(repoRoot, ".env"));

function sendJson(res: ServerResponse, status: number, body: unknown): void {
  res.statusCode = status;
  res.setHeader("content-type", "application/json; charset=utf-8");
  res.end(JSON.stringify(body));
}

function readBody(req: IncomingMessage, limit: number): Promise<string> {
  return new Promise((ok, fail) => {
    let size = 0;
    const chunks: Buffer[] = [];
    req.on("data", (chunk: Buffer) => {
      size += chunk.length;
      if (size > limit) {
        fail(new Error("请求体过大"));
        req.destroy();
      } else {
        chunks.push(chunk);
      }
    });
    req.on("end", () => ok(Buffer.concat(chunks).toString("utf8")));
    req.on("error", fail);
  });
}

/**
 * 先播后补的流式响应（NDJSON，一行一个事件）：
 *   {type:"preview", ...}  首个可播版本（增强阶段还在跑）
 *   {type:"final", ...}    最终版本（增强补上；或增强失败时与首个版本相同，enhancement.status = failed）
 *   {type:"error", error}  首个版本都没生成出来
 * 不在服务端保存会话：断线后最终版本仍会写入历史，可从「AI 历史」打开。
 */
async function streamGenerate(
  res: ServerResponse,
  run: (onPreview: (preview: object) => void) => Promise<object>
): Promise<void> {
  res.statusCode = 200;
  res.setHeader("content-type", "application/x-ndjson; charset=utf-8");
  res.setHeader("cache-control", "no-cache");
  const send = (event: object) => void (res.writableEnded || res.write(`${JSON.stringify(event)}\n`));
  try {
    const final = await run((preview) => send({ type: "preview", ok: true, ...preview }));
    send({ type: "final", ok: true, ...final });
  } catch (err) {
    send({ type: "error", ok: false, error: err instanceof Error ? err.message : String(err) });
  }
  res.end();
}

/** 请求体里的文档输入；格式按显式值或扩展名推断。 */
function documentInputOf(raw: unknown): { id?: string; title?: string; text: string; format: "text" | "markdown" } | undefined {
  if (!raw || typeof raw !== "object") return undefined;
  const document = raw as Record<string, unknown>;
  if (typeof document.text !== "string") return undefined;
  const id = typeof document.id === "string" && document.id ? document.id : undefined;
  const title = typeof document.title === "string" && document.title ? document.title : undefined;
  const markdown =
    document.format === "markdown" || (document.format !== "text" && typeof title === "string" && /\.(md|markdown)$/i.test(title));
  return {
    ...(id ? { id } : {}),
    ...(title ? { title } : {}),
    text: document.text,
    format: markdown ? "markdown" : "text",
  };
}

interface ResolvedPlayable {
  playable: string;
  playableId?: string;
  buildId?: string;
  publishedAt?: string;
  compiledOk?: boolean;
  live: boolean;
  source: "published" | "live" | "snapshot";
  liveError?: string;
}

type ResolvePlayableResult = { ok: true; value: ResolvedPlayable } | { ok: false; status: number; error: string };

/** 历史播放与音频生成共用：发布版本 → 现算 → playable.json 快照。 */
async function resolvePlayableForRun(server: ViteDevServer, runId: string, playableId?: string): Promise<ResolvePlayableResult> {
  if (!isSafeRunId(runId)) return { ok: false, status: 400, error: "runId 非法" };
  const publication = (await server.ssrLoadModule(
    resolve(repoRoot, "scripts/lib/publication.ts")
  )) as typeof import("../../scripts/lib/publication");
  const stores = publication.publicationStoresForRun(runId, runsDir);
  const published = playableId
    ? await publication.readPlayable(runId, playableId, runsDir, stores)
    : await publication.readPublishedPlayable(runId, runsDir, stores);
  if (published) {
    return {
      ok: true,
      value: {
        playable: published.playable,
        playableId: published.playableId,
        buildId: published.buildId,
        publishedAt: published.publishedAt,
        compiledOk: published.ok,
        live: false,
        source: "published",
      },
    };
  }
  if (playableId) return { ok: false, status: 404, error: "指定版本不存在" };

  let liveError: string | undefined;
  try {
    const mod = (await server.ssrLoadModule(resolve(repoRoot, "scripts/lib/live-run.ts"))) as typeof import("../../scripts/lib/live-run");
    if (runAccess(runId, runsDir) === "live") {
      const live = await mod.computeRunPlayable(runId, runsDir);
      return { ok: true, value: { playable: live.playable, compiledOk: live.ok, live: true, source: "live" } };
    }
  } catch (err) {
    liveError = err instanceof Error ? err.message : String(err);
  }
  const playable = readRunPlayable(runId, runsDir);
  if (!playable) return { ok: false, status: 404, error: liveError ?? "这次运行没有可播放产物" };
  return { ok: true, value: { playable, live: false, source: "snapshot", ...(liveError ? { liveError } : {}) } };
}

interface AudioPayload {
  status: "pending" | "ready" | "failed" | "none";
  url?: string;
  durationMs?: number;
  error?: string;
}

function audioFor(runId: string, playable: string): AudioPayload {
  try {
    const config = resolveAudioConfig();
    if (!config) return { status: "none" };
    const info = prepareRunAudio(runId, runDir(runId, runsDir), playable, config);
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

/** 播放器内的 AI 生成接口（仅 dev server；provider/key 留在 Node 侧）。 */
function generateApi(): Plugin {
  return {
    name: "aniany-generate-api",
    apply: "serve",
    configureServer(server) {
      server.middlewares.use("/api/generate", async (req, res) => {
        if (req.method !== "POST") return sendJson(res, 405, { ok: false, error: "只支持 POST" });
        try {
          const raw = await readBody(req, 2_000_000);
          const payload = JSON.parse(raw) as {
            question?: unknown;
            document?: unknown;
            progressive?: unknown;
            mixed?: unknown;
            explanationUnits?: unknown;
          };
          const question = typeof payload.question === "string" ? payload.question : "";
          const document = documentInputOf(payload.document);
          const mixed = payload.mixed === true;
          const explanationUnits = payload.explanationUnits !== false;
          const request = {
            ...(question ? { question } : {}),
            ...(document ? { document } : {}),
            ...(mixed ? { mixed } : {}),
            explanationUnits,
          };
          const mod = (await server.ssrLoadModule(
            resolve(repoRoot, "scripts/lib/generate-playable.ts")
          )) as typeof import("../../scripts/lib/generate-playable");
          if (payload.progressive === true) return await streamGenerate(res, (onPreview) => mod.generatePlayable({ ...request, onPreview }));
          const result = await mod.generatePlayable(request);
          return sendJson(res, 200, { ok: true, ...result });
        } catch (err) {
          if (res.headersSent) return res.end();
          return sendJson(res, 422, { ok: false, error: err instanceof Error ? err.message : String(err) });
        }
      });
    },
  };
}

function answerApi(): Plugin {
  return {
    name: "aniany-answer-api",
    apply: "serve",
    configureServer(server) {
      server.middlewares.use("/api/answer", async (req, res) => {
        if (req.method !== "POST") return sendJson(res, 405, { ok: false, error: "只支持 POST" });
        try {
          const raw = await readBody(req, 2_000_000);
          const payload = JSON.parse(raw) as { question?: unknown; document?: unknown };
          const question = typeof payload.question === "string" ? payload.question : "";
          const document = documentInputOf(payload.document);
          const mod = (await server.ssrLoadModule(resolve(repoRoot, "scripts/lib/answer-run.ts"))) as typeof import("../../scripts/lib/answer-run");
          const result = await mod.generateAnswer({ ...(question ? { question } : {}), ...(document ? { document } : {}) });
          return sendJson(res, 200, { ok: true, ...result });
        } catch (err) {
          return sendJson(res, 422, { ok: false, error: err instanceof Error ? err.message : String(err) });
        }
      });
    },
  };
}

/** 内容寻址的 run 音频：ai-runs/<runId>/audio/<playableHash>.mp3。 */
function mediaApi(): Plugin {
  return {
    name: "aniany-media-api",
    apply: "serve",
    configureServer(server) {
      server.middlewares.use("/media/audio", (req, res) => {
        if (req.method !== "GET") return sendJson(res, 405, { ok: false, error: "只支持 GET" });
        const url = new URL(req.url ?? "/", "http://localhost");
        const parts = url.pathname.split("/").filter(Boolean);
        if (parts.length !== 2) return sendJson(res, 404, { ok: false, error: "音频不存在" });
        const [runId, name] = parts;
        const hash = name?.endsWith(".mp3") ? name.slice(0, -4) : "";
        if (!runId || !isSafeRunId(runId) || !/^[a-f0-9]{64}$/.test(hash)) {
          return sendJson(res, 404, { ok: false, error: "音频不存在" });
        }
        const root = resolve(runsDir);
        const file = resolve(root, runId, "audio", `${hash}.mp3`);
        if (!file.startsWith(root + sep) || !existsSync(file)) return sendJson(res, 404, { ok: false, error: "音频不存在" });
        res.statusCode = 200;
        res.setHeader("content-type", "audio/mpeg");
        res.setHeader("cache-control", "public, max-age=31536000, immutable");
        createReadStream(file)
          .on("error", () => res.destroy())
          .pipe(res);
      });
    },
  };
}

/**
 * 「AI 历史」接口（仅 dev server，只读 ai-runs/）：
 *   GET /api/runs                → 可播放的历史运行列表（新→旧）
 *   GET /api/runs/playable?runId= → 优先读取当前发布版本；没有发布记录时按当前代码现算，
 *                                  再退回保存的 playable.json 快照
 *   GET /api/runs/playable?runId=&playableId= → 读取指定版本（回滚/固定参考）
 *   GET /api/runs/versions?runId= → 发布版本历史（同一版本只保留最近一次）
 *   POST /api/runs/rollback { runId, playableId } → 切换发布指针，不重新 Build
 */
function runsApi(): Plugin {
  return {
    name: "aniany-runs-api",
    apply: "serve",
    configureServer(server) {
      server.middlewares.use("/api/runs", (req, res) => {
        const url = new URL(req.url ?? "/", "http://localhost");
        if (url.pathname === "/rollback") {
          if (req.method !== "POST") return sendJson(res, 405, { ok: false, error: "只支持 POST" });
          void (async () => {
            try {
              const payload = JSON.parse(await readBody(req, 100_000)) as { runId?: unknown; playableId?: unknown };
              const runId = typeof payload.runId === "string" ? payload.runId : "";
              const playableId = typeof payload.playableId === "string" ? payload.playableId : "";
              if (!runId || !playableId) return sendJson(res, 400, { ok: false, error: "需要 runId 与 playableId" });
              const publication = (await server.ssrLoadModule(resolve(repoRoot, "scripts/lib/publication.ts"))) as typeof import("../../scripts/lib/publication");
              const stores = publication.publicationStoresForRun(runId, runsDir);
              await publication.rollbackPlayable(runId, playableId, runsDir, { stores });
              return sendJson(res, 200, { ok: true, runId, playableId });
            } catch (err) {
              return sendJson(res, 422, { ok: false, error: err instanceof Error ? err.message : String(err) });
            }
          })();
          return;
        }
        if (req.method !== "GET") return sendJson(res, 405, { ok: false, error: "只支持 GET" });
        if (url.pathname === "/" || url.pathname === "") {
          const runs = [...listAnswerRuns(runsDir), ...listPlayableRuns(runsDir)]
            .map((meta) => ({ ...meta, kind: meta.kind ?? "lesson" }))
            .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
          return sendJson(res, 200, { ok: true, runs });
        }
        if (url.pathname === "/versions") {
          const runId = url.searchParams.get("runId") ?? "";
          void (async () => {
            try {
              const publication = (await server.ssrLoadModule(resolve(repoRoot, "scripts/lib/publication.ts"))) as typeof import("../../scripts/lib/publication");
              const stores = publication.publicationStoresForRun(runId, runsDir);
              const versions = await publication.listPublicationVersions(runId, runsDir, stores);
              return sendJson(res, 200, { ok: true, runId, versions });
            } catch (err) {
              return sendJson(res, 422, { ok: false, error: err instanceof Error ? err.message : String(err) });
            }
          })();
          return;
        }
        if (url.pathname === "/answer") {
          const runId = url.searchParams.get("runId") ?? "";
          const answer = readRunAnswer(runId, runsDir);
          return answer
            ? sendJson(res, 200, { ok: true, runId, answer })
            : sendJson(res, 404, { ok: false, error: "这次运行没有文本回答" });
        }
        if (url.pathname === "/source") {
          const runId = url.searchParams.get("runId") ?? "";
          void (async () => {
            const mod = (await server.ssrLoadModule(resolve(repoRoot, "scripts/lib/run-source.ts"))) as typeof import("../../scripts/lib/run-source");
            const source = await mod.readRunSource(runId, runsDir);
            sendJson(res, source ? 200 : 404, source ? { ok: true, runId, source } : { ok: false, error: "这次运行没有可回链的原文" });
          })();
          return;
        }
        if (url.pathname === "/playable") {
          const runId = url.searchParams.get("runId") ?? "";
          const playableId = url.searchParams.get("playableId") ?? undefined;
          void (async () => {
            try {
              const resolved = await resolvePlayableForRun(server, runId, playableId);
              if (!resolved.ok) return sendJson(res, resolved.status, { ok: false, error: resolved.error });
              const value = resolved.value;
              return sendJson(res, 200, {
                ok: true,
                runId,
                playable: value.playable,
                ...(value.playableId ? { playableId: value.playableId } : {}),
                ...(value.buildId ? { buildId: value.buildId } : {}),
                ...(value.publishedAt ? { publishedAt: value.publishedAt } : {}),
                ...(value.compiledOk !== undefined ? { compiledOk: value.compiledOk } : {}),
                live: value.live,
                source: value.source,
                ...(value.liveError ? { liveError: value.liveError } : {}),
                audio: audioFor(runId, value.playable),
              });
            } catch (err) {
              return sendJson(res, 422, { ok: false, error: err instanceof Error ? err.message : String(err) });
            }
          })();
          return;
        }
        if (url.pathname === "/audio") {
          const runId = url.searchParams.get("runId") ?? "";
          const playableId = url.searchParams.get("playableId") ?? undefined;
          void (async () => {
            try {
              const resolved = await resolvePlayableForRun(server, runId, playableId);
              if (!resolved.ok) return sendJson(res, resolved.status, { ok: false, error: resolved.error });
              return sendJson(res, 200, { ok: true, runId, audio: audioFor(runId, resolved.value.playable) });
            } catch (err) {
              return sendJson(res, 422, { ok: false, error: err instanceof Error ? err.message : String(err) });
            }
          })();
          return;
        }
        return sendJson(res, 404, { ok: false, error: "未知接口" });
      });
    },
  };
}

export default defineConfig({
  plugins: [generateApi(), answerApi(), runsApi(), mediaApi()],
  server: { host: "127.0.0.1", port: 5173 },
});
