import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { context } from "esbuild";
import type { EventHub } from "./events";

export interface FrontendBuild {
  styles(): string;
  script(): string;
  dispose(): Promise<void>;
}

/** 前端构建与热重载：源码变化 → esbuild + tailwind → 广播 build 序号；失败广播 build-error。 */
export async function startFrontendBuild(appDir: string, events: EventHub): Promise<FrontendBuild> {
  const cssOut = join(tmpdir(), `aniany-debugger-${process.pid}.css`);
  let styles = "";
  let script = "";
  let seq = 0;

  function compileCss(): void {
    execFileSync(join(appDir, "node_modules", ".bin", "tailwindcss"), ["-i", join(appDir, "src", "index.css"), "-o", cssOut, "--minify"], {
      cwd: appDir,
      stdio: ["ignore", "ignore", "inherit"],
    });
    styles = readFileSync(cssOut, "utf8");
  }

  function formatErrors(errors: { location?: { file?: string; line?: number } | null; text: string }[]): string {
    return errors
      .slice(0, 3)
      .map((error) => `${error.location?.file ?? ""}:${error.location?.line ?? ""} ${error.text}`.trim())
      .join("\n");
  }

  const ctx = await context({
    entryPoints: [join(appDir, "src", "main.tsx")],
    bundle: true,
    format: "iife",
    platform: "browser",
    target: "es2022",
    jsx: "automatic",
    alias: { "@": join(appDir, "src") },
    loader: { ".tsx": "tsx", ".ts": "ts", ".css": "empty" },
    define: { "process.env.NODE_ENV": '"development"' },
    write: false,
    logLevel: "silent",
    plugins: [
      {
        name: "aniany-debugger-reload",
        setup(builder) {
          builder.onEnd((result) => {
            if (result.errors.length > 0) {
              events.publish({ type: "build-error", message: formatErrors(result.errors) });
              return;
            }
            try {
              compileCss();
            } catch (error) {
              console.error("tailwind 编译失败：", error);
              events.publish({ type: "build-error", message: `tailwind 编译失败：${error instanceof Error ? error.message : String(error)}` });
              return;
            }
            script = result.outputFiles?.[0]?.text ?? script;
            seq++;
            events.publish({ type: "build", seq });
          });
        },
      },
    ],
  });
  await ctx.rebuild();
  await ctx.watch();

  return {
    styles: () => styles,
    script: () => script,
    dispose: () => ctx.dispose(),
  };
}
