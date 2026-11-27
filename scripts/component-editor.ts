/**
 * 组件编辑器：只调整 props，不写回文档。
 *
 * 启动：pnpm component-editor，浏览器打开 http://127.0.0.1:3457
 */
import { createServer, type IncomingMessage, type ServerResponse } from "node:http";
import { existsSync, readFileSync } from "node:fs";
import { join, resolve, sep } from "node:path";
import { build } from "esbuild";
import { rewriteStageFontCss } from "./lib/stage-fonts";
import { previewComponent, previewDocument } from "./lib/component-preview";
import { DEFAULT_PROFILE_ID, editorProfiles, validateComponent } from "./lib/editor-catalog";
import { EDITOR_MESSAGES } from "./lib/editor-messages";

const PORT = Number(process.env.PORT ?? 3457);
const HOST = process.env.HOST ?? "127.0.0.1";
const MAX_BODY = 1_000_000;

const appDir = join(process.cwd(), "apps", "component-editor");
const FONT_DIR = join(process.cwd(), "assets", "fonts");
const FONT_CSS = rewriteStageFontCss(readFileSync(join(FONT_DIR, "stage-fonts.css"), "utf-8"));
const bundled = await build({
  entryPoints: [join(appDir, "src", "main.ts")],
  bundle: true,
  format: "iife",
  platform: "browser",
  target: "es2022",
  write: false,
  logLevel: "silent",
});
const bundleJs = bundled.outputFiles[0]!.text;

const HTML = `<!DOCTYPE html><html lang="zh"><head><meta charset="utf-8"><title>AniAny Component Editor</title><link rel="icon" href="data:,"><style>${FONT_CSS}</style><style>
  :root { color-scheme: light; --bg:#f7f4ec; --card:#fffdf8; --line:#d8d1c1; --ink:#1f2430; --muted:#6b7080; --accent:#2f6fde; }
  * { box-sizing: border-box; }
  body { margin:0; background:var(--bg); color:var(--ink); font:13px/1.5 -apple-system,BlinkMacSystemFont,"Segoe UI",sans-serif; }
  #app { height:100vh; }
  .layout { display:grid; grid-template-columns: 220px minmax(0,1fr); height:100%; }
  aside { border-right:1px solid var(--line); padding:16px; overflow:auto; }
  aside h1 { font-size:15px; margin:0 0 4px; }
  aside p.hint { color:var(--muted); font-size:11px; margin:0 0 12px; }
  .profile-select { width:100%; margin:0 0 10px; padding:5px 6px; border:1px solid var(--line); border-radius:6px; background:var(--card); color:var(--ink); font:inherit; }
  aside button { display:block; width:100%; margin:2px 0; padding:6px 8px; border:1px solid transparent; border-radius:6px; background:transparent; color:var(--muted); text-align:left; cursor:pointer; font:inherit; }
  aside button:hover { background:#efe9dc; color:var(--ink); }
  aside button.active { border-color:rgba(47,111,222,.35); background:rgba(47,111,222,.06); color:var(--ink); font-weight:600; }
  main { padding:20px; overflow:auto; }
  .header { display:flex; align-items:center; gap:8px; margin-bottom:12px; }
  .header .dirty { margin-left:auto; font-size:11px; color:#a0691c; }
  .tag { border:1px solid var(--line); border-radius:999px; padding:1px 8px; color:var(--muted); font-size:11px; }
  .preview-block { max-width:720px; margin-bottom:16px; }
  .preview-bar { display:flex; align-items:center; gap:8px; margin-bottom:6px; font-size:12px; }
  .preview-bar button, .preview-bar .file { border:1px solid var(--line); background:var(--card); border-radius:6px; padding:3px 10px; cursor:pointer; font:inherit; }
  .preview-bar .file { margin-left:auto; }
  .preview-bar .file input { display:none; }
  .preview-bar button { margin-left:6px; }
  .preview-frame { position:relative; width:100%; height:320px; overflow:hidden; border:1px solid var(--line); border-radius:8px; background:#1b1b2a; }
  .preview-stage { position:absolute; top:0; left:0; transform-origin:0 0; }
  .document-bar { display:flex; align-items:center; gap:8px; max-width:720px; margin-bottom:12px; padding:6px 8px; border:1px solid var(--line); border-radius:8px; background:var(--card); }
  .document-bar span { font-size:12px; color:var(--muted); white-space:nowrap; }
  .document-bar select { flex:1; min-width:0; }
  .document-bar button { border:1px solid var(--line); background:transparent; border-radius:6px; padding:3px 10px; cursor:pointer; font:inherit; font-size:12px; }
  .presets { display:flex; align-items:center; flex-wrap:wrap; gap:6px; max-width:720px; margin-bottom:12px; }
  .presets .hint { margin:0; }
  .presets button { border:1px solid var(--line); background:var(--card); border-radius:999px; padding:3px 10px; cursor:pointer; font:inherit; font-size:12px; }
  .fields { display:grid; gap:10px; max-width:720px; }
  .field { display:grid; gap:4px; }
  .field > .label { font-size:11.5px; color:var(--muted); }
  .field input[type=text], .field input[type=number], .field select, .field textarea { width:100%; padding:6px 8px; border:1px solid var(--line); border-radius:6px; background:var(--card); color:var(--ink); font:inherit; }
  .field textarea { resize:vertical; }
  .field textarea.bad { border-color:#d0453a; }
  .actions { display:flex; gap:8px; margin:16px 0 12px; }
  button.primary { border:1px solid var(--accent); background:var(--accent); color:#fff; border-radius:6px; padding:6px 12px; cursor:pointer; font:inherit; }
  .actions button:not(.primary) { border:1px solid var(--line); background:var(--card); border-radius:6px; padding:6px 12px; cursor:pointer; font:inherit; }
  button:disabled { opacity:.45; cursor:default; }
  .result { max-width:720px; border:1px solid var(--line); border-radius:6px; background:var(--card); padding:8px; white-space:pre-wrap; }
  .props { max-width:720px; border:1px solid var(--line); border-radius:6px; background:#fbf8f1; padding:10px; overflow:auto; font-size:11px; }
  .hint { color:var(--muted); font-size:11px; }
</style></head><body><div id="app"></div><script>${bundleJs}</script><script>
  (() => {
    let connected = false;
    let reloadedAt = 0;
    const reload = () => {
      const now = Date.now();
      if (now - reloadedAt < 500) return;
      reloadedAt = now;
      location.reload();
    };
    const events = new EventSource("/api/events");
    events.onopen = () => {
      if (connected) reload();
      connected = true;
    };
  })();
</script></body></html>`;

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

const server = createServer((req, res) => {
  void (async () => {
    const url = new URL(req.url ?? "/", "http://localhost");
    const fontMatch = url.pathname.match(/^\/fonts\/(.+)$/);
    if (req.method === "GET" && fontMatch) {
      const requested = resolve(FONT_DIR, decodeURIComponent(fontMatch[1]!));
      if (!requested.startsWith(`${FONT_DIR}${sep}`) || !existsSync(requested)) {
        res.writeHead(404);
        res.end();
        return;
      }
      const ext = requested.slice(requested.lastIndexOf("."));
      const type = ext === ".woff2" ? "font/woff2" : ext === ".css" ? "text/css; charset=utf-8" : "application/octet-stream";
      res.writeHead(200, { "Content-Type": type, "Cache-Control": "max-age=3600" });
      res.end(readFileSync(requested));
      return;
    }

    if (req.method === "GET" && url.pathname === "/") {
      res.setHeader("content-type", "text/html; charset=utf-8");
      res.end(HTML);
      return;
    }
    if (req.method === "GET" && url.pathname === "/api/events") {
      res.writeHead(200, {
        "content-type": "text/event-stream; charset=utf-8",
        "cache-control": "no-cache, no-transform",
        connection: "keep-alive",
      });
      res.write("retry: 500\n\n");
      const heartbeat = setInterval(() => res.write(": ping\n\n"), 15_000);
      req.on("close", () => clearInterval(heartbeat));
      return;
    }
    if (req.method === "GET" && url.pathname === "/api/editor-catalog") {
      sendJson(res, 200, { profiles: editorProfiles(), messages: EDITOR_MESSAGES });
      return;
    }
    if (req.method === "POST" && url.pathname === "/api/validate") {
      try {
        const payload = JSON.parse(await readBody(req, MAX_BODY)) as { profile?: unknown; type?: unknown; props?: unknown };
        const profile = typeof payload.profile === "string" ? payload.profile : DEFAULT_PROFILE_ID;
        const type = typeof payload.type === "string" ? payload.type : "";
        const result = validateComponent(profile, type, payload.props);
        sendJson(res, result.ok ? 200 : 422, result);
      } catch (err) {
        sendJson(res, 422, { ok: false, error: err instanceof Error ? err.message : String(err) });
      }
      return;
    }
    if (req.method === "POST" && url.pathname === "/api/preview-document") {
      try {
        const payload = JSON.parse(await readBody(req, MAX_BODY)) as { profile?: unknown; document?: unknown };
        const profile = typeof payload.profile === "string" ? payload.profile : DEFAULT_PROFILE_ID;
        sendJson(res, 200, previewDocument(profile, payload.document));
      } catch (err) {
        sendJson(res, 422, { ok: false, error: err instanceof Error ? err.message : String(err) });
      }
      return;
    }
    if (req.method === "POST" && url.pathname === "/api/preview") {
      try {
        const payload = JSON.parse(await readBody(req, MAX_BODY)) as { profile?: unknown; type?: unknown; props?: unknown };
        const profile = typeof payload.profile === "string" ? payload.profile : DEFAULT_PROFILE_ID;
        const type = typeof payload.type === "string" ? payload.type : "";
        sendJson(res, 200, previewComponent(profile, type, payload.props));
      } catch (err) {
        sendJson(res, 422, { ok: false, error: err instanceof Error ? err.message : String(err) });
      }
      return;
    }
    sendJson(res, 404, { ok: false, error: "未知接口" });
  })().catch((err: unknown) => {
    if (!res.headersSent) sendJson(res, 500, { ok: false, error: err instanceof Error ? err.message : String(err) });
    else res.end();
  });
});

server.listen(PORT, HOST, () => {
  console.log(`Component Editor: http://${HOST}:${PORT}`);
});
