import { execFileSync } from "node:child_process";
import { createHash, randomUUID } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, renameSync, rmSync, statSync, writeFileSync } from "node:fs";
import { dirname, join, relative } from "node:path";
import { resolveTencentTtsConfig, synthesizeTencent, type TencentTtsConfig } from "./tencent-tts";

/** 一节课的旁白 → 单句缓存 + 整轨缓存；AI 音频永远写在 run 目录里，随 run 一起清理。 */

export const EDGE_VOICE = "zh-CN-XiaoxiaoNeural";
export const TRACK_VERSION = 1;
const SENTENCE_ATTEMPTS = 3;
const SENTENCE_CONCURRENCY = 4;
const MIN_RATE = 0.85;
const MAX_RATE = 1.25;

/** 与 `packages/runtime/src/narration.ts` 保持一致；Vite config 不能加载 workspace runtime 包。 */
export function narrationRate(actualMs: number, slotMs: number): number {
  if (!(actualMs > 0) || !(slotMs > 0)) return 1;
  return Math.min(MAX_RATE, Math.max(MIN_RATE, actualMs / slotMs));
}

export interface Narration {
  text: string;
  at: number;
  duration: number;
}

export interface Lesson {
  documentId: string;
  duration: number;
  narrations: Narration[];
}

export interface AudioConfig {
  provider: "edge" | "tencent";
  edgeVoice?: string;
  tencent?: TencentTtsConfig;
}

export type RunAudioStatus = "pending" | "ready" | "failed" | "none";

export interface RunAudio {
  status: RunAudioStatus;
  playableHash: string;
  narrationHash: string;
  voice: string;
  trackVersion: number;
  /** 相对 run 目录的 track 路径。 */
  file?: string;
  durationMs?: number;
  error?: string;
  createdAt: string;
  updatedAt: string;
}

export interface PreparedRunAudio extends RunAudio {
  url?: string;
}

export interface Placed {
  file: string;
  at: number;
  rate: number;
}

export interface ResolveAudioOptions {
  /** 没有显式 TTS_PROVIDER、也没有腾讯密钥时是否回退 edge-tts。 */
  allowEdge?: boolean;
}

/** Vite config 与 SSR 模块可能各加载一份本模块，用 globalThis 共享同一批合成任务。 */
const audioGlobal = globalThis as typeof globalThis & { __anianyAudioInFlight?: Map<string, Promise<PreparedRunAudio>> };
const inFlight = (audioGlobal.__anianyAudioInFlight ??= new Map<string, Promise<PreparedRunAudio>>());

function envValue(env: NodeJS.ProcessEnv, name: string): string | undefined {
  return env[name]?.trim() || undefined;
}

/** 服务端默认不静默回退 edge；批量脚本显式 allowEdge。 */
export function resolveAudioConfig(env: NodeJS.ProcessEnv = process.env, options: ResolveAudioOptions = {}): AudioConfig | undefined {
  const explicit = envValue(env, "TTS_PROVIDER")?.toLowerCase();
  if (explicit && explicit !== "edge" && explicit !== "tencent") {
    throw new Error(`TTS_PROVIDER 只能是 edge 或 tencent，收到：${explicit}`);
  }
  const hasTencent = Boolean(envValue(env, "TENCENT_TTS_SECRET_ID") ?? envValue(env, "TENCENT_SECRET_ID"));
  if (explicit === "tencent" || (!explicit && hasTencent)) {
    return { provider: "tencent", tencent: resolveTencentTtsConfig(env) };
  }
  if (explicit === "edge" || (options.allowEdge && !explicit)) {
    return { provider: "edge", edgeVoice: envValue(env, "EDGE_TTS_VOICE") ?? EDGE_VOICE };
  }
  return undefined;
}

export function voiceKey(config: AudioConfig): string {
  if (config.provider === "tencent" && config.tencent) {
    const voice = config.tencent;
    return `tencent-${voice.voiceType}-${voice.sampleRate}-${voice.speed}-${voice.volume}`;
  }
  return `edge-${config.edgeVoice ?? EDGE_VOICE}`;
}

export function parseLesson(playable: string): Lesson {
  const doc = JSON.parse(playable) as {
    documentId: string;
    duration: number;
    timeline: Array<{ kind: string; text?: string; at: number; duration: number }>;
  };
  return {
    documentId: doc.documentId,
    duration: doc.duration,
    narrations: doc.timeline
      .filter((entry) => entry.kind === "narration" && typeof entry.text === "string" && entry.text.trim().length > 0)
      .map((entry) => ({ text: entry.text!, at: entry.at, duration: entry.duration })),
  };
}

export function hashNarrations(narrations: readonly Narration[]): string {
  return createHash("sha256")
    .update(JSON.stringify(narrations.map((item) => [item.text, item.at, item.duration])))
    .digest("hex");
}

export function playableHash(playable: string): string {
  return createHash("sha256").update(playable).digest("hex");
}

function sentenceHash(text: string, voice: string): string {
  return createHash("sha256").update(`${voice}\n${TRACK_VERSION}\n${text}`).digest("hex").slice(0, 24);
}

export function runAudioDir(runDir: string): string {
  return join(runDir, "audio");
}

export function trackFile(runDir: string, narrationHashValue: string): string {
  return join(runAudioDir(runDir), `${narrationHashValue}.mp3`);
}

function metaFile(runDir: string, narrationHashValue: string): string {
  return join(runAudioDir(runDir), `${narrationHashValue}.json`);
}

export function audioUrl(runId: string, narrationHashValue: string, voice: string, trackVersion = TRACK_VERSION): string {
  const variant = createHash("sha256").update(`${voice}:${trackVersion}`).digest("hex").slice(0, 12);
  return `/media/audio/${encodeURIComponent(runId)}/${narrationHashValue}.mp3?v=${variant}`;
}

export function durationOf(file: string): number {
  const raw = execFileSync("ffprobe", ["-v", "error", "-show_entries", "format=duration", "-of", "csv=p=0", file], { encoding: "utf8" });
  return Math.round(Number(raw.trim()) * 1000);
}

export function validAudio(file: string): boolean {
  try {
    return existsSync(file) && statSync(file).size > 0 && durationOf(file) > 0;
  } catch {
    return false;
  }
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function mapLimit<T, R>(items: readonly T[], limit: number, fn: (item: T, index: number) => Promise<R>): Promise<R[]> {
  const results = new Array<R>(items.length);
  let next = 0;
  let failure: unknown;
  const workers = Array.from({ length: Math.min(limit, items.length) }, async () => {
    for (;;) {
      if (failure) return;
      const index = next;
      next += 1;
      if (index >= items.length) return;
      try {
        results[index] = await fn(items[index]!, index);
      } catch (err) {
        failure = err;
        return;
      }
    }
  });
  await Promise.all(workers);
  if (failure) throw failure;
  return results;
}

function atomicWriteJson(file: string, value: unknown): void {
  mkdirSync(dirname(file), { recursive: true });
  const tmp = `${file}.${randomUUID()}.tmp`;
  writeFileSync(tmp, `${JSON.stringify(value, null, 2)}\n`, "utf8");
  renameSync(tmp, file);
}

function audioMeta(
  status: RunAudioStatus,
  playableHashValue: string,
  narrationHash: string,
  voice: string,
  createdAt = new Date().toISOString(),
  extra: Pick<RunAudio, "file" | "durationMs" | "error"> = {}
): RunAudio {
  return {
    status,
    playableHash: playableHashValue,
    narrationHash,
    voice,
    trackVersion: TRACK_VERSION,
    createdAt,
    updatedAt: new Date().toISOString(),
    ...(extra.file !== undefined ? { file: extra.file } : {}),
    ...(extra.durationMs !== undefined ? { durationMs: extra.durationMs } : {}),
    ...(extra.error !== undefined ? { error: extra.error } : {}),
  };
}

export function readRunAudio(runDir: string, narrationHashValue: string): RunAudio | undefined {
  try {
    const raw = JSON.parse(readFileSync(metaFile(runDir, narrationHashValue), "utf8")) as RunAudio;
    return raw && typeof raw === "object" && typeof raw.status === "string" ? raw : undefined;
  } catch {
    return undefined;
  }
}

function readyMeta(runDir: string, narrationHash: string, voice: string): RunAudio | undefined {
  const meta = readRunAudio(runDir, narrationHash);
  if (!meta) return undefined;
  if (meta.narrationHash !== narrationHash || meta.voice !== voice || meta.trackVersion !== TRACK_VERSION) return undefined;
  if (meta.status === "none") return meta;
  if (meta.status !== "ready" || !meta.file) return undefined;
  return validAudio(join(runDir, meta.file)) ? meta : undefined;
}

function withUrl(meta: RunAudio, runId: string): PreparedRunAudio {
  return meta.status === "ready" ? { ...meta, url: audioUrl(runId, meta.narrationHash, meta.voice, meta.trackVersion) } : meta;
}

/** 合成单句；写临时文件并 rename，避免 0 字节 / 半截 mp3 被当成缓存。 */
export async function synthesizeSentence(text: string, file: string, config: AudioConfig): Promise<void> {
  let lastError: unknown;
  for (let attempt = 0; attempt < SENTENCE_ATTEMPTS; attempt++) {
    const tmp = `${file}.${randomUUID()}.tmp.mp3`;
    try {
      if (config.provider === "tencent") {
        if (!config.tencent) throw new Error("腾讯云 TTS 配置缺失");
        writeFileSync(tmp, await synthesizeTencent(text, config.tencent));
      } else {
        execFileSync(
          "python3",
          ["-m", "edge_tts", "--voice", config.edgeVoice ?? EDGE_VOICE, "--text", text, "--write-media", tmp],
          { stdio: "pipe" }
        );
      }
      if (!validAudio(tmp)) throw new Error("音频不完整");
      renameSync(tmp, file);
      return;
    } catch (err) {
      lastError = err;
    } finally {
      rmSync(tmp, { force: true });
    }
    if (attempt < SENTENCE_ATTEMPTS - 1) await sleep(1000);
  }
  const detail = lastError instanceof Error ? `：${lastError.message}` : "";
  throw new Error(`语音合成失败（${config.provider}）${detail}：${text.slice(0, 40)}`);
}

/** 按 at 把每句放到时间轴上；语音与字幕槽不等长时用 atempo 拉伸到槽长。 */
export function buildLessonTrack(lesson: Lesson, placed: readonly Placed[], target: string): void {
  if (placed.length === 0) throw new Error("没有可拼的旁白");
  const tmp = `${target}.${randomUUID()}.tmp.mp3`;
  const inputs = placed.flatMap((item) => ["-i", item.file]);
  const filters = placed.map((item, i) => `[${i}:a]atempo=${item.rate.toFixed(4)},adelay=${Math.round(item.at)}|${Math.round(item.at)}[a${i}]`);
  const labels = placed.map((_, i) => `[a${i}]`).join("");
  const pad = `apad=whole_dur=${(lesson.duration / 1000).toFixed(3)}`;
  const mixed = placed.length === 1 ? `${labels}${pad}[out]` : `${labels}amix=inputs=${placed.length}:normalize=0:dropout_transition=0,${pad}[out]`;
  try {
    execFileSync(
      "ffmpeg",
      ["-y", ...inputs, "-filter_complex", `${filters.join(";")};${mixed}`, "-map", "[out]", "-c:a", "libmp3lame", "-b:a", "48k", "-ar", "24000", "-ac", "1", tmp],
      { stdio: "pipe" }
    );
    if (!validAudio(tmp)) throw new Error("拼轨结果不完整");
    renameSync(tmp, target);
  } finally {
    rmSync(tmp, { force: true });
  }
}

async function generateRunAudio(
  runId: string,
  runDir: string,
  playable: string,
  config: AudioConfig
): Promise<PreparedRunAudio> {
  const playableHashValue = playableHash(playable);
  const lesson = parseLesson(playable);
  const narrationHash = hashNarrations(lesson.narrations);
  const voice = voiceKey(config);
  if (!existsSync(runDir)) {
    return audioMeta("failed", playableHashValue, narrationHash, voice, undefined, { error: "run 已删除" });
  }
  const ready = readyMeta(runDir, narrationHash, voice);
  if (ready) return withUrl(ready, runId);
  if (lesson.narrations.length === 0) {
    const none = audioMeta("none", playableHashValue, narrationHash, voice);
    atomicWriteJson(metaFile(runDir, narrationHash), none);
    return none;
  }

  const pending = audioMeta("pending", playableHashValue, narrationHash, voice);
  atomicWriteJson(metaFile(runDir, narrationHash), pending);

  try {
    const sentenceDir = join(runAudioDir(runDir), "sentences", voice);
    mkdirSync(sentenceDir, { recursive: true });
    const files = await mapLimit(lesson.narrations, SENTENCE_CONCURRENCY, async (narration) => {
      const file = join(sentenceDir, `${sentenceHash(narration.text, voice)}.mp3`);
      if (!validAudio(file)) await synthesizeSentence(narration.text, file, config);
      return file;
    });

    if (!existsSync(runDir)) throw new Error("run 已删除");
    const target = trackFile(runDir, narrationHash);
    buildLessonTrack(
      lesson,
      lesson.narrations.map((narration, index) => ({
        file: files[index]!,
        at: narration.at,
        rate: narrationRate(durationOf(files[index]!), narration.duration),
      })),
      target
    );
    const readyMetaValue = audioMeta("ready", playableHashValue, narrationHash, voice, pending.createdAt, {
      file: relative(runDir, target),
      durationMs: durationOf(target),
    });
    atomicWriteJson(metaFile(runDir, narrationHash), readyMetaValue);
    return withUrl(readyMetaValue, runId);
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    if (existsSync(runDir)) {
      atomicWriteJson(metaFile(runDir, narrationHash), audioMeta("failed", playableHashValue, narrationHash, voice, pending.createdAt, { error: message }));
    }
    return audioMeta("failed", playableHashValue, narrationHash, voice, pending.createdAt, { error: message });
  }
}

/** 同一 run + 旁白 的并发请求合并成一次合成。 */
export async function ensureRunAudio(runId: string, runDir: string, playable: string, config: AudioConfig): Promise<PreparedRunAudio> {
  const playableHashValue = playableHash(playable);
  const lesson = parseLesson(playable);
  const narrationHash = hashNarrations(lesson.narrations);
  const voice = voiceKey(config);
  if (!existsSync(runDir)) {
    return audioMeta("failed", playableHashValue, narrationHash, voice, undefined, { error: "run 已删除" });
  }
  const ready = readyMeta(runDir, narrationHash, voice);
  if (ready) return withUrl(ready, runId);

  const key = `${runDir}:${narrationHash}`;
  const existing = inFlight.get(key);
  if (existing) return existing;
  const task = generateRunAudio(runId, runDir, playable, config).finally(() => inFlight.delete(key));
  inFlight.set(key, task);
  return task;
}

/** 立即返回当前状态；未命中时在后台开始生成。 */
export function prepareRunAudio(runId: string, runDir: string, playable: string, config: AudioConfig): PreparedRunAudio {
  const playableHashValue = playableHash(playable);
  const lesson = parseLesson(playable);
  const narrationHash = hashNarrations(lesson.narrations);
  const voice = voiceKey(config);
  const ready = readyMeta(runDir, narrationHash, voice);
  if (ready) return withUrl(ready, runId);
  if (lesson.narrations.length === 0) {
    const none = audioMeta("none", playableHashValue, narrationHash, voice);
    if (existsSync(runDir)) atomicWriteJson(metaFile(runDir, narrationHash), none);
    return none;
  }
  void ensureRunAudio(runId, runDir, playable, config).catch(() => undefined);
  return audioMeta("pending", playableHashValue, narrationHash, voice);
}
