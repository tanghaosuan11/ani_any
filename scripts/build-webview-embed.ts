/** 把 `apps/player-web` 的内嵌入口产物内联成单文件 HTML，写进移动端的 `src/webview/embed-html.ts`。 */
import { spawnSync } from "node:child_process";
import { mkdirSync, readFileSync, readdirSync, statSync, writeFileSync } from "node:fs";
import { createHash } from "node:crypto";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const repoRoot = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const appDir = resolve(repoRoot, "apps/player-web");
const distDir = resolve(appDir, "dist-embed");
const target = resolve(repoRoot, "apps/player-mobile/src/webview/embed-html.ts");

const build = spawnSync("pnpm", ["--filter", "@aniany/player-web", "build:embed"], { cwd: repoRoot, stdio: "inherit" });
if (build.status !== 0) process.exit(build.status ?? 1);

let html = readFileSync(resolve(distDir, "embed.html"), "utf8");

/** 内联 <script src> / <link rel=stylesheet>；返回被内联过的文件名，供后面判断"漏网"的资源。 */
const inlined = new Set<string>();

function read(distPath: string): string {
  const name = distPath.replace(/^\.?\//, "");
  inlined.add(name);
  return readFileSync(resolve(distDir, name), "utf8");
}

function inline(html: string): string {
  return html
    .replace(/<script\b([^>]*?)\ssrc="([^"]+)"([^>]*)><\/script>/g, (_match, _before: string, src: string) => {
      return `<script type="module">\n${read(src).replace(/<\/script/gi, "<\\/script")}\n</script>`;
    })
    .replace(/<link\b[^>]*rel="stylesheet"[^>]*href="([^"]+)"[^>]*>/g, (_match, href: string) => {
      return `<style>\n${read(href).replace(/<\/style/gi, "<\\/style")}\n</style>`;
    });
}

html = inline(html);

/**
 * 版本号写进 HTML 的 meta：宿主 HUD 会显示它。
 * 这是为了防"改了 renderer-web 但忘了重新生成 embed"——包里还是旧播放器、却看起来一切正常。
 */
const version = createHash("sha256").update(html).digest("hex").slice(0, 8);
html = html.replace("<head>", `<head>\n    <meta name="aniany-embed" content="${version}" />`);

const leftovers = readdirSync(distDir).filter(
  (name) => name !== "embed.html" && !inlined.has(name) && statSync(resolve(distDir, name)).isFile()
);
if (leftovers.length > 0) {
  console.warn(`⚠️  dist 里还有没被内联的文件：${leftovers.join(", ")}（单文件 HTML 里它们会 404）`);
}

mkdirSync(dirname(target), { recursive: true });
writeFileSync(
  target,
  `/**
 * 由 \`pnpm webview:embed\` 生成（apps/player-web 内嵌入口的单文件产物），勿手改。
 * 源码：apps/player-web/src/embed/main.ts
 * 版本：${version}（改了 renderer-web / embed 之后必须重新生成，否则包里还是旧播放器）
 */
export const EMBED_VERSION = "${version}";
export const EMBED_HTML = ${JSON.stringify(html)};
`,
  "utf8"
);

/**
 * 渲染器开关也写成生成文件：`process.env` 在 Metro 的 babel 缓存里容易失效（实测两个包打出来一模一样），
 * 写进文件内容是确定性的——内容变了缓存必然失效，而且能在包里 grep 到 `renderer:skia` 核对。
 */
const renderer = process.env.EXPO_PUBLIC_RENDERER === "skia" ? "skia" : "web";
const choiceTarget = resolve(repoRoot, "apps/player-mobile/src/renderer-choice.generated.ts");
writeFileSync(
  choiceTarget,
  `/** 由 \`pnpm webview:embed\` 按 EXPO_PUBLIC_RENDERER 生成，勿手改。 */
export const RENDERER: "web" | "skia" = "${renderer}";
/** 进包标记：构建后可以在 Hermes bundle 里 grep 到，用来确认这个包到底是哪一版。 */
export const RENDERER_TAG = "renderer:${renderer}";
`,
  "utf8"
);

const kb = (bytes: number): string => `${(bytes / 1024).toFixed(0)}KB`;
console.log(`✔ ${target.replace(repoRoot + "/", "")}  v${version}  ${kb(Buffer.byteLength(html))}`);
console.log(`✔ 渲染器：${renderer}（${choiceTarget.replace(repoRoot + "/", "")}）`);
