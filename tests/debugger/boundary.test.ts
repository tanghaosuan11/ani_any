import { readFileSync, readdirSync, statSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

function files(dir: string): string[] {
  const out: string[] = [];
  for (const entry of readdirSync(dir)) {
    const path = join(dir, entry);
    if (statSync(path).isDirectory()) out.push(...files(path));
    else if (path.endsWith(".ts") || path.endsWith(".tsx")) out.push(path);
  }
  return out;
}

describe("Debugger 前端边界", () => {
  const allowed = new Set([
    "@aniany/contracts",
    "@aniany/core",
    "@aniany/runtime",
    "@aniany/renderer-web",
    "@aniany/debug-contracts",
    "@aniany/debug-core",
  ]);
  const all = files(join(process.cwd(), "apps", "debugger", "src"));
  const source = all.map((file) => ({ file, text: readFileSync(file, "utf-8") }));

  it("前端只依赖纯逻辑包", () => {
    for (const { file, text } of source) {
      for (const match of text.matchAll(/from\s+"(@aniany\/[^"]+)"/g)) {
        expect(allowed.has(match[1]!), `${file} import 了 ${match[1]}`).toBe(true);
      }
    }
  });

  it("不 import Node 内置模块", () => {
    for (const { file, text } of source) {
      expect(text, file).not.toMatch(/from\s+"(node:|fs|path|http|os|crypto)"/);
    }
  });

  it("server 侧经 DebugSource 读产物", () => {
    const serverFiles = files(join(process.cwd(), "scripts", "debugger"));
    const text = serverFiles.map((file) => readFileSync(file, "utf-8")).join("\n");
    expect(text).toContain("../lib/debug/source");
    // readFileSync 用于读构建产物（Tailwind 的 CSS）；run 产物仍然只能走 DebugSource。
    expect(text).not.toMatch(/FileArtifactStore|FileRunStore/);
  });
});
