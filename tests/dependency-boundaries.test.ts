import { existsSync, readFileSync, readdirSync, statSync } from "node:fs";
import { dirname, join } from "node:path";
import { describe, expect, it } from "vitest";

/**
 * 独立性验收与依赖红线的 package.json 强制。
 *
 * 标准：改一个阶段实现，下游 diff = 0。校验创作阶段 / compile 的包依赖边界。
 */

function listSourceFiles(dir: string): string[] {
  const out: string[] = [];
  for (const entry of readdirSync(dir)) {
    const path = join(dir, entry);
    if (statSync(path).isDirectory()) out.push(...listSourceFiles(path));
    else if (path.endsWith(".ts")) out.push(path);
  }
  return out;
}

/** 实际 import 的 @aniany/* 包（只看 src，不看 test）。子路径归一到包名。 */
function sourceImports(name: string): Set<string> {
  const dir = join(process.cwd(), "packages", name, "src");
  const imports = new Set<string>();
  for (const file of listSourceFiles(dir)) {
    for (const match of readFileSync(file, "utf-8").matchAll(/from\s+"(@aniany\/[^"]+)"/g)) {
      const specifier = match[1]!;
      const packageName = specifier.split("/").slice(0, 2).join("/");
      imports.add(packageName);
    }
  }
  return imports;
}

function importsOfFile(relativePath: string): Set<string> {
  const text = readFileSync(join(process.cwd(), relativePath), "utf-8");
  return new Set([...text.matchAll(/from\s+"([^"]+)"/g)].map((match) => match[1]!));
}

function isDomainImport(id: string): boolean {
  return id === "@aniany/domains" || id.startsWith("@aniany/domains/");
}

/** 领域包本体；`/profiles` 是装配入口，脚本可以经它访问示例常量。 */
function isDomainPack(id: string): boolean {
  return isDomainImport(id) && !id.startsWith("@aniany/domains/profiles");
}

function packageNames(): string[] {
  return readdirSync(join(process.cwd(), "packages"), { withFileTypes: true })
    .filter((entry) => entry.isDirectory())
    .map((entry) => entry.name)
    .filter((name) => {
      try {
        statSync(join(process.cwd(), "packages", name, "src"));
        return true;
      } catch {
        return false;
      }
    });
}

function readPackage(name: string): { deps: Record<string, string> } {
  const pkg = JSON.parse(readFileSync(join(process.cwd(), "packages", name, "package.json"), "utf-8")) as {
    dependencies?: Record<string, string>;
    devDependencies?: Record<string, string>;
  };
  return {
    deps: { ...(pkg.dependencies ?? {}), ...(pkg.devDependencies ?? {}) },
  };
}

/** 从入口文件递归跟踪本地 import 与 authoring 子路径，用于检查 Build 装配链。 */
function buildGraphImports(entry: string): Set<string> {
  const seen = new Set<string>();
  const imports = new Set<string>();
  const walk = (file: string) => {
    if (seen.has(file) || !existsSync(file)) return;
    seen.add(file);
    for (const match of readFileSync(file, "utf-8").matchAll(/from\s+"([^"]+)"/g)) {
      const specifier = match[1]!;
      imports.add(specifier);
      let next: string | undefined;
      if (specifier.startsWith(".")) {
        const base = join(dirname(file), specifier);
        next = [base.endsWith(".ts") ? base : `${base}.ts`, join(base, "index.ts")].find((candidate) => existsSync(candidate));
      } else if (specifier.startsWith("@aniany/authoring/")) {
        const sub = specifier.slice("@aniany/authoring/".length);
        next = join(process.cwd(), "packages", "authoring", "src", `${sub}.ts`);
      }
      if (next) walk(next);
    }
  };
  walk(join(process.cwd(), entry));
  return imports;
}

describe("依赖红线：实际 import 必须已声明", () => {
  it("contracts 主入口不引用 node 模块", () => {
    for (const specifier of buildGraphImports("packages/contracts/src/index.ts")) {
      expect(specifier.startsWith("node:")).toBe(false);
    }
  });

  it("components 主入口不引用 node 模块", () => {
    for (const specifier of buildGraphImports("packages/components/src/index.ts")) {
      expect(specifier.startsWith("node:")).toBe(false);
    }
  });

  it("导入都声明在 package.json", () => {
    for (const name of packageNames()) {
      const { deps } = readPackage(name);
      for (const imported of sourceImports(name)) {
        expect(deps[imported], `${name} 未声明依赖 ${imported}`).toBeDefined();
      }
    }
  });

  it("底层包不反向依赖上层", () => {
    expect(new Set(sourceImports("figures"))).toEqual(new Set(["@aniany/contracts", "@aniany/core"]));
    expect(new Set(sourceImports("engine"))).toEqual(new Set(["@aniany/contracts", "@aniany/core"]));
    expect([...sourceImports("contracts")]).toEqual([]);
    expect([...sourceImports("core")]).toEqual(["@aniany/contracts"]);
  });

  it("domains 只依赖基础包", () => {
    expect(new Set(sourceImports("domains"))).toEqual(
      new Set(["@aniany/components", "@aniany/contracts", "@aniany/core", "@aniany/figures"])
    );
  });

  it("domains 子模块不越界 import", () => {
    const allowed: Record<string, readonly string[]> = {
      "packages/domains/src/packs/algebra.ts": ["zod", "@aniany/core", "@aniany/contracts"],
      "packages/domains/src/packs/general.ts": ["@aniany/core", "@aniany/contracts"],
      "packages/domains/src/packs/circuit.ts": ["@aniany/contracts", "@aniany/components", "@aniany/figures"],
      "packages/domains/src/packs/mechanics.ts": ["@aniany/contracts", "@aniany/components"],
    };
    for (const [file, allowedImports] of Object.entries(allowed)) {
      for (const specifier of importsOfFile(file)) {
        if (specifier.startsWith(".")) continue;
        expect(allowedImports, `${file} 不允许 import ${specifier}`).toContain(specifier);
      }
    }
  });

  it("authoring 不 import engine", () => {
    const imports = sourceImports("authoring");
    expect(imports.has("@aniany/engine")).toBe(false);
    expect(imports.has("@aniany/workflow")).toBe(false);
    for (const imported of imports) expect(isDomainImport(imported)).toBe(false);
  });
});

describe("装配层/客户端边界", () => {
  function importsOf(relativePath: string): Set<string> {
    const text = readFileSync(join(process.cwd(), relativePath), "utf-8");
    return new Set([...text.matchAll(/from\s+"(@aniany\/[^"]+)"/g)].map((m) => m[1]!));
  }

  it("scripts 只经 profiles 访问领域", () => {
    for (const file of [
      "scripts/run.ts",
      "scripts/run-circuit.ts",
      "scripts/lib/generate-playable.ts",
      "scripts/lib/run-offline.ts",
    ]) {
      const imports = importsOf(file);
      for (const imported of imports) {
        expect(isDomainPack(imported), `${file} 直接依赖 ${imported}`).toBe(false);
      }
    }
  });

  it("player 客户端只依赖 runtime", () => {
    const imports = importsOf("apps/player-web/src/main.ts");
    for (const imported of imports) {
      expect(isDomainImport(imported)).toBe(false);
      expect(imported).not.toBe("@aniany/authoring");
      expect(imported).not.toBe("@aniany/engine");
      expect(imported).not.toBe("@aniany/workflow");
      expect(imported).not.toBe("@aniany/pipeline");
      expect(imported).not.toBe("@aniany/models");
    }
  });

  it("Build 装配不依赖模型", () => {
    const build = buildGraphImports("packages/workflow/src/build.ts");
    expect(build.has("@aniany/models")).toBe(false);
    expect(build.has("@aniany/authoring")).toBe(false);
    expect(build.has("@aniany/authoring/composition")).toBe(true);
    expect(build.has("@aniany/authoring/staging")).toBe(true);

    const compile = buildGraphImports("packages/workflow/src/compile-stage.ts");
    expect(compile.has("@aniany/models")).toBe(false);
    expect(compile.has("@aniany/authoring")).toBe(false);
  });
});

describe("依赖红线（package.json 强制）", () => {
  it("authoring 不依赖 engine", () => {
    const { deps } = readPackage("authoring");
    expect(deps["@aniany/engine"]).toBeUndefined();
    expect(deps["@aniany/workflow"]).toBeUndefined();
    expect(deps["@aniany/pipeline"]).toBeUndefined();
  });

  it("engine 不依赖 authoring", () => {
    const { deps } = readPackage("engine");
    expect(deps["@aniany/authoring"]).toBeUndefined();
    expect(deps["@aniany/workflow"]).toBeUndefined();
  });

  it("contracts 不得依赖任何实现包", () => {
    const { deps } = readPackage("contracts");
    for (const key of Object.keys(deps)) {
      expect(key.startsWith("@aniany/")).toBe(false);
    }
  });

  it("contracts 主入口不含组件实现", () => {
    const dir = join(process.cwd(), "packages", "contracts", "src");
    for (const file of listSourceFiles(dir)) {
      if (file.endsWith("testing.ts")) continue;
      // 组件实现的特征是写出 expand 的函数体（接口声明只有签名、以分号结尾）。
      const src = readFileSync(file, "utf-8");
      expect(src, file).not.toMatch(/\bexpand\s*\([^)]*\)\s*\{/);
      expect(src, file).not.toMatch(/\bexpand\s*:\s*(\([^)]*\)|\w+)\s*=>/);
    }
    const index = readFileSync(join(dir, "index.ts"), "utf-8");
    expect(index).not.toMatch(/["']\.\/testing["']/);
  });

  it("models 主入口不含本地配置", () => {
    const index = readFileSync(join(process.cwd(), "packages/models/src/index.ts"), "utf-8");
    expect(index).not.toMatch(/["']\.\/opencode-go["']/);
  });

  it("domains 不依赖阶段实现", () => {
    const { deps } = readPackage("domains");
    expect(deps["@aniany/authoring"]).toBeUndefined();
    expect(deps["@aniany/engine"]).toBeUndefined();
    expect(deps["@aniany/renderer-web"]).toBeUndefined();
    expect(deps["@aniany/runtime"]).toBeUndefined();
  });

  it("components 只依赖 contracts", () => {
    const { deps } = readPackage("components");
    expect(deps["@aniany/contracts"]).toBeDefined();
    expect(deps["@aniany/figures"]).toBeDefined();
    expect(deps["@aniany/authoring"]).toBeUndefined();
    expect(deps["@aniany/engine"]).toBeUndefined();
    expect(deps["@aniany/runtime"]).toBeUndefined();
    expect(deps["@aniany/renderer-web"]).toBeUndefined();
  });

  it("timeline 只消费编译产物", () => {
    const src = readFileSync(join(process.cwd(), "packages/engine/src/timeline.ts"), "utf-8");
    expect(src).not.toMatch(/from "\.\/typeset"/);
    expect(src).not.toMatch(/\bparseTerms\b/);
    expect(src).not.toMatch(/\breadTemplate\b/);
    expect(src).not.toMatch(/props as Record<string, unknown>[\s\S]*?latexs/);
  });

  it("renderer 只依赖 playable", () => {
    const src = readFileSync(join(process.cwd(), "packages/renderer-web/src/renderer.ts"), "utf-8");
    expect(src).not.toMatch(/@aniany\/engine/);
    expect(src).not.toMatch(/@aniany\/authoring/);
    expect(src).not.toMatch(/@aniany\/layout/);
  });

  it("figures 只依赖 core", () => {
    const { deps } = readPackage("figures");
    expect(deps["@aniany/authoring"]).toBeUndefined();
    expect(deps["@aniany/components"]).toBeUndefined();
    expect(deps["@aniany/engine"]).toBeUndefined();
    expect(deps["@aniany/renderer-web"]).toBeUndefined();
  });
});

describe("规格依赖表与实际依赖一致", () => {
  /** 解析「包 | 运行时依赖」表。 */
  function specTable(): Map<string, string[]> {
    const spec = readFileSync(join(process.cwd(), "docs", "v2-contracts-spec.md"), "utf-8");
    const section = spec.slice(spec.indexOf("### 2.6"), spec.indexOf("### 2.6") + 6000);
    const table = new Map<string, string[]>();
    for (const match of section.matchAll(/^\| `@aniany\/([\w-]+)` \| ([^|]+) \|$/gm)) {
      const deps = match[2]!.trim() === "—" ? [] : match[2]!.split(",").map((d) => d.trim());
      table.set(match[1]!, deps.sort());
    }
    return table;
  }

  function actualDeps(dir: string): string[] {
    const pkg = JSON.parse(readFileSync(join(process.cwd(), dir, "package.json"), "utf-8")) as { dependencies?: Record<string, string> };
    return Object.keys(pkg.dependencies ?? {}).filter((d) => d.startsWith("@aniany/")).map((d) => d.slice("@aniany/".length)).sort();
  }

  it("依赖表与 package.json 一致", () => {
    const table = specTable();
    const dirs = [...packageNames().map((name) => ["packages/" + name, name] as const), ["apps/player-web", "player-web"] as const];
    for (const [dir, name] of dirs) {
      expect(table.has(name), `规格依赖表缺少 ${name}`).toBe(true);
      expect(table.get(name), `${name} 的依赖与规格不一致`).toEqual(actualDeps(dir));
    }
    expect([...table.keys()].sort()).toEqual(dirs.map(([, name]) => name).sort());
  });
});

