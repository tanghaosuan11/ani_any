import { execFileSync } from "node:child_process";
import { createHash, createHmac, randomUUID } from "node:crypto";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

/** 腾讯云基础语音合成（TextToVoice）：单次最多 150 个汉字，超出按句切分后用 ffmpeg 拼回。 */

const HOST = "tts.tencentcloudapi.com";
const SERVICE = "tts";
const VERSION = "2019-08-23";
const ACTION = "TextToVoice";
const MAX_TEXT_CHARS = 150;

export interface TencentTtsConfig {
  secretId: string;
  secretKey: string;
  region: string;
  voiceType: number;
  sampleRate: number;
  speed: number;
  volume: number;
}

function envValue(env: NodeJS.ProcessEnv, name: string): string | undefined {
  return env[name]?.trim() || undefined;
}

function envNumber(env: NodeJS.ProcessEnv, name: string, fallback: number): number {
  const value = envValue(env, name);
  if (value === undefined) return fallback;
  const parsed = Number(value);
  if (!Number.isFinite(parsed)) throw new Error(`${name} 不是有效数字：${value}`);
  return parsed;
}

/** 腾讯云 TTS 配置：密钥只从环境读，不写日志。 */
export function resolveTencentTtsConfig(env: NodeJS.ProcessEnv = process.env): TencentTtsConfig {
  const secretId = envValue(env, "TENCENT_TTS_SECRET_ID") ?? envValue(env, "TENCENT_SECRET_ID");
  const secretKey = envValue(env, "TENCENT_TTS_SECRET_KEY") ?? envValue(env, "TENCENT_SECRET_KEY");
  if (!secretId || !secretKey) {
    throw new Error("腾讯云 TTS 未配置：请在 .env 设置 TENCENT_TTS_SECRET_ID / TENCENT_TTS_SECRET_KEY。");
  }
  return {
    secretId,
    secretKey,
    region: envValue(env, "TENCENT_TTS_REGION") ?? "ap-guangzhou",
    // 101026 智希（通用女声）、101001 智瑜（情感女声）、101027 智梅（通用女声）。
    voiceType: envNumber(env, "TENCENT_TTS_VOICE_TYPE", 101026),
    sampleRate: envNumber(env, "TENCENT_TTS_SAMPLE_RATE", 16000),
    speed: envNumber(env, "TENCENT_TTS_SPEED", 0),
    volume: envNumber(env, "TENCENT_TTS_VOLUME", 0),
  };
}

function sha256(value: string): string {
  return createHash("sha256").update(value).digest("hex");
}

function hmac(key: string | Buffer, value: string): Buffer {
  return createHmac("sha256", key).update(value).digest();
}

function sign(config: TencentTtsConfig, action: string, payload: string, timestamp: number): string {
  const date = new Date(timestamp * 1000).toISOString().slice(0, 10);
  const canonicalHeaders = `content-type:application/json; charset=utf-8\nhost:${HOST}\nx-tc-action:${action.toLowerCase()}\n`;
  const signedHeaders = "content-type;host;x-tc-action";
  const canonicalRequest = ["POST", "/", "", canonicalHeaders, signedHeaders, sha256(payload)].join("\n");
  const scope = `${date}/${SERVICE}/tc3_request`;
  const stringToSign = ["TC3-HMAC-SHA256", String(timestamp), scope, sha256(canonicalRequest)].join("\n");
  const secretDate = hmac(`TC3${config.secretKey}`, date);
  const secretService = hmac(secretDate, SERVICE);
  const secretSigning = hmac(secretService, "tc3_request");
  const signature = hmac(secretSigning, stringToSign).toString("hex");
  return `TC3-HMAC-SHA256 Credential=${config.secretId}/${scope}, SignedHeaders=${signedHeaders}, Signature=${signature}`;
}

function textLimit(text: string, limit: number): boolean {
  return text.length <= limit;
}

/** 按句、再按逗号、最后硬切，保证每段不超过腾讯云单次限制。 */
export function splitTencentText(text: string, limit = MAX_TEXT_CHARS): string[] {
  const normalized = text.trim();
  if (!normalized) return [];
  if (textLimit(normalized, limit)) return [normalized];

  const sentences = normalized.split(/(?<=[。！？!?；;])/).filter((item) => item.length > 0);
  const chunks: string[] = [];
  let current = "";
  const push = (): void => {
    const value = current.trim();
    if (value) chunks.push(value);
    current = "";
  };

  for (const sentence of sentences) {
    if (textLimit(sentence, limit)) {
      if (current.length + sentence.length > limit) push();
      current += sentence;
      continue;
    }
    push();
    const clauses = sentence.split(/(?<=[，,、])/).filter((item) => item.length > 0);
    for (const clause of clauses) {
      if (textLimit(clause, limit)) {
        if (current.length + clause.length > limit) push();
        current += clause;
      } else {
        push();
        for (let i = 0; i < clause.length; i += limit) chunks.push(clause.slice(i, i + limit));
      }
    }
  }
  push();
  return chunks;
}

interface TencentTtsResponse {
  Response?: {
    Audio?: string;
    RequestId?: string;
    Error?: { Code?: string; Message?: string };
  };
}

async function request(text: string, config: TencentTtsConfig): Promise<Buffer> {
  const timestamp = Math.floor(Date.now() / 1000);
  const payload = JSON.stringify({
    Text: text,
    SessionId: randomUUID(),
    Volume: config.volume,
    Speed: config.speed,
    ProjectId: 0,
    ModelType: 1,
    VoiceType: config.voiceType,
    PrimaryLanguage: 1,
    SampleRate: config.sampleRate,
    Codec: "mp3",
  });
  const response = await fetch(`https://${HOST}`, {
    method: "POST",
    headers: {
      Authorization: sign(config, ACTION, payload, timestamp),
      "Content-Type": "application/json; charset=utf-8",
      "X-TC-Action": ACTION,
      "X-TC-Timestamp": String(timestamp),
      "X-TC-Version": VERSION,
      "X-TC-Region": config.region,
    },
    body: payload,
  });
  const raw = await response.text();
  let body: TencentTtsResponse;
  try {
    body = JSON.parse(raw) as TencentTtsResponse;
  } catch {
    throw new Error(`腾讯云 TTS 返回非 JSON（HTTP ${response.status}）：${raw.slice(0, 200)}`);
  }
  const error = body.Response?.Error;
  if (error) throw new Error(`腾讯云 TTS ${error.Code ?? "Error"}：${error.Message ?? "未知错误"}`);
  if (!body.Response?.Audio) throw new Error(`腾讯云 TTS 没有返回音频（HTTP ${response.status}）`);
  return Buffer.from(body.Response.Audio, "base64");
}

export async function synthesizeTencent(text: string, config: TencentTtsConfig): Promise<Buffer> {
  const chunks = splitTencentText(text);
  if (chunks.length === 0) throw new Error("腾讯云 TTS 文本为空");
  if (chunks.length === 1) return request(chunks[0]!, config);

  const dir = mkdtempSync(join(tmpdir(), "aniany-tts-"));
  try {
    const files: string[] = [];
    for (let i = 0; i < chunks.length; i++) {
      const file = join(dir, `${i}.mp3`);
      writeFileSync(file, await request(chunks[i]!, config));
      files.push(file);
    }
    const list = join(dir, "list.txt");
    writeFileSync(list, files.map((file) => `file '${file.replaceAll("'", "'\\''")}'`).join("\n"));
    const output = join(dir, "joined.mp3");
    execFileSync(
      "ffmpeg",
      ["-y", "-v", "error", "-f", "concat", "-safe", "0", "-i", list, "-c:a", "libmp3lame", "-b:a", "48k", "-ar", "24000", "-ac", "1", output],
      { stdio: "pipe" }
    );
    return readFileSync(output);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}
