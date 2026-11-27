import { existsSync, readFileSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";

export interface AuthOptions {
  authPath?: string;
  homeDir?: string;
  env?: NodeJS.ProcessEnv;
}

export class ProviderConfigError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "ProviderConfigError";
  }
}

function authCandidates(options: AuthOptions): string[] {
  const home = options.homeDir ?? homedir();
  const env = options.env ?? process.env;
  const xdg = env.XDG_DATA_HOME;
  return [
    ...(options.authPath ? [options.authPath] : []),
    ...(xdg ? [join(xdg, "opencode", "auth.json")] : []),
    join(home, ".local", "share", "opencode", "auth.json"),
    join(home, ".config", "opencode", "auth.json"),
  ];
}

/** 读取本地 OpenCode auth.json 里某个 provider 的 key；文件缺失或结构不合法时抛配置错误。 */
export function readProviderKey(provider: string, options: AuthOptions = {}): string | undefined {
  const path = authCandidates(options).find((candidate) => existsSync(candidate));
  if (!path) {
    throw new ProviderConfigError("未找到 OpenCode 本地 auth.json；请先 `opencode /connect`，或设置对应 provider 的 key。");
  }
  let raw: unknown;
  try {
    raw = JSON.parse(readFileSync(path, "utf-8"));
  } catch (err) {
    throw new ProviderConfigError(`OpenCode auth.json 解析失败：${err instanceof Error ? err.message : String(err)}`);
  }
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) throw new ProviderConfigError("OpenCode auth.json 结构不合法");
  const entry = (raw as Record<string, unknown>)[provider];
  if (!entry || typeof entry !== "object" || Array.isArray(entry)) return undefined;
  const key = (entry as Record<string, unknown>).key;
  return typeof key === "string" && key.length > 0 ? key : undefined;
}
