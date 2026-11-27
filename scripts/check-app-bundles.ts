import { join } from "node:path";
import { build } from "esbuild";

/** CI 用：只打包、不启动服务，验证 Debugger / 组件编辑器的浏览器入口可构建。 */

const root = process.cwd();

await build({
  entryPoints: [join(root, "apps", "component-editor", "src", "main.ts")],
  bundle: true,
  format: "iife",
  platform: "browser",
  target: "es2022",
  write: false,
  logLevel: "silent",
});

await build({
  entryPoints: [join(root, "apps", "debugger", "src", "main.tsx")],
  bundle: true,
  format: "iife",
  platform: "browser",
  target: "es2022",
  jsx: "automatic",
  alias: { "@": join(root, "apps", "debugger", "src") },
  loader: { ".tsx": "tsx", ".ts": "ts", ".css": "empty" },
  define: { "process.env.NODE_ENV": '"production"' },
  write: false,
  logLevel: "silent",
});

console.log("app bundles ok");
