/**
 * Debugger 服务入口：装配 source / 命令 / 事件 / 前端构建，然后监听。
 *
 * 启动：pnpm debugger，浏览器打开 http://127.0.0.1:3456
 * 只读 ai-runs/ 下的产物；默认先按当前代码现算，失败回退磁盘，并在页面上标明模式。
 */
import { createServer } from "node:http";
import { join } from "node:path";
import { DebugSource } from "../lib/debug/source";
import { VisualDiffer } from "../lib/debug/visual-diff";
import { createCommands } from "./commands";
import { EventHub } from "./events";
import { HttpError, sendJson } from "./http";
import { renderHtml } from "./html";
import { handleRequest } from "./routes";
import { FileRunSource } from "./sources/file-run";
import { FixtureSource } from "./sources/fixture";
import { startFrontendBuild } from "./watch";

const PORT = Number(process.env.PORT ?? 3456);
const HOST = process.env.HOST ?? "127.0.0.1";
const appDir = join(process.cwd(), "apps", "debugger");
// 组件编辑器是独立服务：只注入地址，跳转与数据都由前端自己拼。
const COMPONENT_EDITOR_ORIGIN = process.env.COMPONENT_EDITOR_URL ?? "http://127.0.0.1:3457";

const events = new EventHub();
const build = await startFrontendBuild(appDir, events);
const debug = new DebugSource();
const source = new FileRunSource(debug);
const fixtureSource = new FixtureSource();
const differ = new VisualDiffer();
const commands = new Map(createCommands().map((command) => [command.id, command]));

const html = (): string => renderHtml({ styles: build.styles(), script: build.script(), componentEditorOrigin: COMPONENT_EDITOR_ORIGIN });

const server = createServer((req, res) => {
  handleRequest(req, res, { source, fixtureSource, differ, events, html, commands }).catch((error: unknown) => {
    const status = error instanceof HttpError ? error.status : 500;
    const message = error instanceof Error ? error.message : String(error);
    sendJson(res, status, { error: message });
  });
});

// tsx watch 重启时发 SIGTERM：先关 SSE / esbuild watcher / 连接再退出，
// 否则进程会撑到被强杀，端口释放不及时导致重启 EADDRINUSE。
const shutdown = (): void => {
  events.closeAll();
  void build.dispose();
  server.closeAllConnections();
  server.close(() => process.exit(0));
  setTimeout(() => process.exit(0), 800).unref();
};
process.on("SIGTERM", shutdown);
process.on("SIGINT", shutdown);

server.listen(PORT, HOST, () => {
  console.log(`Debugger: http://${HOST}:${PORT}`);
});
