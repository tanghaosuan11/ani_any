import { execFileSync } from "node:child_process";
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { loadDotEnv } from "./lib/env";
import { resolveTencentTtsConfig, synthesizeTencent } from "./lib/tencent-tts";

/** 腾讯云 TTS 连通性检查：合成一句到 .cache/audio/tts-check.mp3。 */

loadDotEnv();

async function main(): Promise<void> {
  const config = resolveTencentTtsConfig();
  const text = process.argv.slice(2).join(" ").trim() || "这是一段腾讯云语音合成测试。";
  const audio = await synthesizeTencent(text, config);
  const dir = join(process.cwd(), ".cache", "audio");
  mkdirSync(dir, { recursive: true });
  const file = join(dir, "tts-check.mp3");
  writeFileSync(file, audio);
  const seconds = Number(
    execFileSync("ffprobe", ["-v", "error", "-show_entries", "format=duration", "-of", "csv=p=0", file], { encoding: "utf8" }).trim()
  );
  console.log(`ok · 音色 ${config.voiceType} · ${audio.byteLength} bytes · ${seconds.toFixed(2)} s`);
  console.log(`试听：${file}`);
}

main().catch((err: unknown) => {
  console.error(err instanceof Error ? err.message : err);
  process.exitCode = 1;
});
