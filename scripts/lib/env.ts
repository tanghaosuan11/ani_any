import { existsSync } from "node:fs";
import { join } from "node:path";

/** 脚本入口读一次仓库根目录的 .env；缺失或格式错误时保持现有进程环境。 */
export function loadDotEnv(path = join(process.cwd(), ".env")): void {
  if (!existsSync(path)) return;
  const loadEnvFile = (process as NodeJS.Process & { loadEnvFile?: (file: string) => void }).loadEnvFile;
  try {
    loadEnvFile?.call(process, path);
  } catch {
    // 保留 shell 里已导出的变量。
  }
}
