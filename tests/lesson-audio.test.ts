import { copyFileSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, relative } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import {
  TRACK_VERSION,
  audioUrl,
  hashNarrations,
  parseLesson,
  playableHash,
  prepareRunAudio,
  resolveAudioConfig,
  trackFile,
  voiceKey,
} from "../scripts/lib/lesson-audio";

const dirs: string[] = [];

afterEach(() => {
  for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true });
});

function tempDir(): string {
  const dir = mkdtempSync(join(tmpdir(), "aniany-audio-test-"));
  dirs.push(dir);
  return dir;
}

function playable(text = "测试旁白"): string {
  return JSON.stringify({
    documentId: "doc-test",
    duration: 3960,
    timeline: text ? [{ kind: "narration", text, at: 0, duration: 3960 }] : [],
  });
}

describe("run 音频缓存", () => {
  it("没有旁白直接返回 none", () => {
    const dir = tempDir();
    const value = playable("");
    const info = prepareRunAudio("run-test", dir, value, { provider: "edge" });
    expect(info.status).toBe("none");
  });

  it("同 hash 命中不再合成", () => {
    const dir = tempDir();
    const value = playable();
    const config = { provider: "edge" as const };
    const hash = playableHash(value);
    const lesson = parseLesson(value);
    const narrationHash = hashNarrations(lesson.narrations);
    const file = trackFile(dir, narrationHash);
    mkdirSync(join(dir, "audio"), { recursive: true });
    copyFileSync(join(process.cwd(), "assets/audio/lessons/demo-bicycle.mp3"), file);
    writeFileSync(
      join(dir, "audio", `${narrationHash}.json`),
      JSON.stringify({
        status: "ready",
        playableHash: hash,
        narrationHash,
        voice: voiceKey(config),
        trackVersion: TRACK_VERSION,
        file: relative(dir, file),
        durationMs: 3960,
      })
    );
    const info = prepareRunAudio("run-test", dir, value, config);
    expect(info.status).toBe("ready");
    expect(info.url).toBe(audioUrl("run-test", narrationHash, voiceKey(config)));
  });

  it("旁白变了 hash 就变", () => {
    const a = parseLesson(playable("甲")).narrations;
    const b = parseLesson(playable("乙")).narrations;
    expect(hashNarrations(a)).not.toBe(hashNarrations(b));
  });

  it("显式 tencent 优先于自动回退", () => {
    const config = resolveAudioConfig({
      TTS_PROVIDER: "tencent",
      TENCENT_TTS_SECRET_ID: "id",
      TENCENT_TTS_SECRET_KEY: "key",
    });
    expect(config?.provider).toBe("tencent");
  });

  it("没有配置时服务端不生成音频", () => {
    expect(resolveAudioConfig({})).toBeUndefined();
    expect(resolveAudioConfig({}, { allowEdge: true })?.provider).toBe("edge");
  });
});
