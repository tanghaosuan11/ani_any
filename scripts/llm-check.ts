/**
 * 查看当前真实 LLM 配置；`--ping` 发一次最小请求验证连通性。
 * 用法：pnpm llm:check [--ping]
 */
import { existsSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import { resolveOpenRouterChat } from "@aniany/models";
import { resolveOpenCodeGo } from "@aniany/models/opencode-go";
import { createRuntimeModels } from "./lib/llm";

function authPath(): string | undefined {
  const home = homedir();
  const xdg = process.env.XDG_DATA_HOME;
  return [
    ...(xdg ? [join(xdg, "opencode", "auth.json")] : []),
    join(home, ".local", "share", "opencode", "auth.json"),
    join(home, ".config", "opencode", "auth.json"),
  ].find((path) => existsSync(path));
}

function displayPath(path: string): string {
  const home = homedir();
  return path.startsWith(home) ? `~${path.slice(home.length)}` : path;
}

async function main(): Promise<void> {
  const apiKey = process.env.ANIANY_API_KEY;
  if (process.env.ANIANY_PROVIDER?.toLowerCase() === "openrouter") {
    try {
      const config = resolveOpenRouterChat();
      console.log("provider: openrouter");
      console.log(`baseURL: ${config.baseURL}`);
      console.log(`model: ${config.model}`);
      console.log(`auth: ${process.env.OPENROUTER_API_KEY ? "OPENROUTER_API_KEY" : displayPath(authPath() ?? "auth.json")}`);
    } catch (err) {
      console.error(`openrouter 不可用：${err instanceof Error ? err.message : String(err)}`);
      process.exitCode = 1;
      return;
    }
  } else if (apiKey) {
    console.log("provider: openai-compatible");
    console.log(`baseURL: ${process.env.ANIANY_BASE_URL ?? "https://api.openai.com/v1"}`);
    console.log(`model: ${process.env.ANIANY_MODEL ?? "gpt-4o"}`);
    console.log("auth: ANIANY_API_KEY");
  } else {
    try {
      const config = resolveOpenCodeGo();
      console.log("provider: opencode-go");
      console.log(`baseURL: ${config.baseURL}`);
      console.log(`model: ${config.model}`);
      console.log(`auth: ${process.env.OPENCODE_GO_API_KEY ? "OPENCODE_GO_API_KEY" : displayPath(authPath() ?? "auth.json")}`);
    } catch (err) {
      console.error(`opencode-go 不可用：${err instanceof Error ? err.message : String(err)}`);
      process.exitCode = 1;
      return;
    }
  }

  if (!process.argv.includes("--ping")) return;
  const models = createRuntimeModels();
  const result = await models.chat.generate({ system: "只回答 pong", user: "ping", timeoutMs: 30_000 });
  console.log(`ping: ${result.text.trim().slice(0, 40)} · ${models.label}`);
}

main().catch((err) => {
  console.error(err instanceof Error ? err.message : String(err));
  process.exit(1);
});
