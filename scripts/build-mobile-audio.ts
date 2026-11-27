/** 把每节课的旁白按时间轴拼成一条音轨（ffmpeg），生成两端共用的 documentId → 音轨映射。 */
import { createHash } from "node:crypto";
import { mkdirSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { demoPlayables } from "../apps/player-web/src/demo-playable";
import { loadDotEnv } from "./lib/env";
import {
  buildLessonTrack,
  durationOf,
  narrationRate,
  parseLesson,
  resolveAudioConfig,
  synthesizeSentence,
  validAudio,
  voiceKey,
  type Lesson,
  type Placed,
} from "./lib/lesson-audio";

const CACHE = join(process.cwd(), ".cache", "audio");
const TRACKS = join(process.cwd(), "assets", "audio", "lessons");
const MOBILE_FIXTURES = join(process.cwd(), "apps", "player-mobile", "src", "fixtures");
const WEB_SRC = join(process.cwd(), "apps", "player-web", "src");

const FIXTURES = ["lesson", "history-plot", "history-timeline", "history-physics", "history-algebra"];

loadDotEnv();

const resolvedConfig = resolveAudioConfig(process.env, { allowEdge: true });
if (!resolvedConfig) throw new Error("没有可用的语音合成 provider");
const CONFIG = resolvedConfig;
const SENTENCES = join(CACHE, voiceKey(CONFIG));

function lessons(): Lesson[] {
  const out = new Map<string, Lesson>();
  for (const caseItem of demoPlayables) {
    const lesson = parseLesson(caseItem.playable);
    out.set(lesson.documentId, lesson);
  }
  for (const slug of FIXTURES) {
    const raw = readFileSync(join(MOBILE_FIXTURES, `${slug}.ts`), "utf8");
    const lesson = parseLesson(JSON.parse(/=\s*(".*");/s.exec(raw)![1]!) as string);
    out.set(lesson.documentId, lesson);
  }
  return [...out.values()].filter((lesson) => lesson.narrations.length > 0);
}

async function main(): Promise<void> {
  mkdirSync(CACHE, { recursive: true });
  mkdirSync(SENTENCES, { recursive: true });
  mkdirSync(TRACKS, { recursive: true });
  const list = lessons();
  const built: Array<{ documentId: string; durationMs: number; bytes: number }> = [];
  let created = 0;

  for (const lesson of list) {
    const placed: Placed[] = [];
    for (const narration of lesson.narrations) {
      const hash = createSentenceHash(narration.text);
      const file = join(SENTENCES, `${hash}.mp3`);
      if (!validAudio(file)) {
        await synthesizeSentence(narration.text, file, CONFIG);
        created++;
      }
      placed.push({ file, at: narration.at, rate: narrationRate(durationOf(file), narration.duration) });
    }

    const target = join(TRACKS, `${lesson.documentId}.mp3`);
    buildLessonTrack(lesson, placed, target);
    built.push({ documentId: lesson.documentId, durationMs: durationOf(target), bytes: statSync(target).size });
  }

  const keep = new Set(built.map((item) => `${item.documentId}.mp3`));
  for (const name of readdirSync(TRACKS)) if (!keep.has(name)) rmSync(join(TRACKS, name));

  const total = built.reduce((n, item) => n + item.bytes, 0);
  writeFileSync(
    join(MOBILE_FIXTURES, "audio.ts"),
    `/** 由 \`pnpm mobile:audio\` 生成，勿手改。${built.length} 节课，${(total / 1024 / 1024).toFixed(1)} MB。 */
export interface LessonAudio {
  source: number;
  durationMs: number;
}

export const LESSON_AUDIO: Record<string, LessonAudio> = {
${built.map((item) => `  ${JSON.stringify(item.documentId)}: { source: require("../../../../assets/audio/lessons/${item.documentId}.mp3"), durationMs: ${item.durationMs} },`).join("\n")}
};
`
  );
  writeFileSync(
    join(WEB_SRC, "lesson-audio.ts"),
    `/** 由 \`pnpm mobile:audio\` 生成，勿手改。${built.length} 节课。 */
${built.map((item, i) => `import track${i} from "../../../assets/audio/lessons/${item.documentId}.mp3?url";`).join("\n")}

export interface LessonAudioClip {
  url: string;
  durationMs: number;
}

export const LESSON_AUDIO: Record<string, LessonAudioClip> = {
${built.map((item, i) => `  ${JSON.stringify(item.documentId)}: { url: track${i}, durationMs: ${item.durationMs} },`).join("\n")}
};
`
  );

  console.log(`音轨 ${built.length} 条（${CONFIG.provider}，新合成 ${created} 句），合计 ${(total / 1024 / 1024).toFixed(1)} MB`);
}

main().catch((err: unknown) => {
  console.error(err instanceof Error ? err.message : err);
  process.exitCode = 1;
});

function createSentenceHash(text: string): string {
  return createHash("sha1").update(text).digest("hex").slice(0, 12);
}
