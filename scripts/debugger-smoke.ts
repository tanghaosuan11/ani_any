/**
 * 调试器 UI 冒烟：只读关键链路（深链、诊断、图、搜索、fixture 只读、交互）。
 * 用法：pnpm test:debugger-ui（自动起一个 3457 端口的服务）；
 * 或对已运行的服务：DEBUGGER_URL=http://127.0.0.1:3456 node --import tsx scripts/debugger-smoke.ts
 */
import { spawn } from "node:child_process";

const port = Number(process.env.SMOKE_PORT ?? 3459);
const url = process.env.DEBUGGER_URL ?? `http://127.0.0.1:${port}`;

async function reachable(target: string): Promise<boolean> {
  try {
    const response = await fetch(`${target}/api/runs`);
    return response.ok;
  } catch {
    return false;
  }
}

async function waitForServer(target: string, timeoutMs: number): Promise<boolean> {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    if (await reachable(target)) return true;
    await new Promise((resolve) => setTimeout(resolve, 500));
  }
  return false;
}

const reuse = await reachable(url);
const child = reuse
  ? undefined
  : spawn(process.execPath, ["--import", "tsx", "scripts/debugger/index.ts"], {
      env: { ...process.env, PORT: String(port) },
      stdio: "ignore",
    });

const cleanup = (): void => {
  if (child && !child.killed) child.kill("SIGTERM");
};

try {
  if (!reuse) {
    const ready = await waitForServer(url, 60_000);
    if (!ready) {
      console.error(`调试器服务没起来：${url}${child?.exitCode != null ? `（子进程退出码 ${child.exitCode}）` : ""}`);
      cleanup();
      process.exit(1);
    }
  }
  process.env.DEBUGGER_URL = url;
  const smoke = (await import("../tests/ui/debugger.smoke")) as { runSmoke(): Promise<number> };
  const failed = await smoke.runSmoke();
  cleanup();
  process.exit(failed === 0 ? 0 : 1);
} catch (error) {
  console.error(error);
  cleanup();
  process.exit(1);
}
