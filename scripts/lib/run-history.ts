import { existsSync, mkdirSync, readFileSync, readdirSync, statSync, writeFileSync } from "node:fs";
import { dirname, join, resolve, sep } from "node:path";
import { fileURLToPath } from "node:url";
import type { AnswerDocument, PracticePolicy } from "@aniany/contracts";
import type { GenerationTiming } from "./generation-timing";

/**
 * AI 运行历史 + run 文件夹标识。
 *
 * 每次生成（播放器内 AI / 离线 / 真实模型 / 电路）都会：
 * - 在 `ai-runs/<runId>/` 落一份 `meta.json`（人类可读标识：问题/来源/领域/模型/状态/时间/阶段）；
 * 历史按各 run 的 `meta.json` 重建，不依赖共享索引文件。
 *
 * 历史与产物一起留在本地，可溯源、对比、重放。
 */

export type RunSource = "player" | "offline" | "live" | "circuit" | "rerun" | "scenario" | "answer";

export type PublishCommit = "published" | "meta-only" | "pointer-failed";

export interface RunStageSummary {
  stageId: string;
  status: string;
  attempts?: number;
  repairs?: number;
  failure?: unknown;
  /** 产物内容哈希（有产物时）。 */
  contentHash?: string;
}

/** 一次运行的标识元数据（写入 meta.json，并作为 index.json 的历史条目）。 */
export interface RunMeta {
  /** 唯一 id（= 文件夹名）。 */
  runId: string;
  source: RunSource;
  /** 重跑来源的运行 id（source = rerun 时）。 */
  parentRunId?: string;
  /** 原始问题（用于识别/搜索）。 */
  question: string;
  /** ISO 时间。 */
  createdAt: string;
  /** 运行状态（manifest.status）。 */
  status: string;
  /** 产物类型：answer 运行不进入可播放历史；mixed 同时有回答与可播放产物。 */
  kind?: "lesson" | "answer" | "mixed";
  /** 入口选择的策略覆盖（重放时复用）。 */
  knowledgeConcepts?: number;
  hedgeUnverified?: boolean;
  /** 本次运行是否生成 explanationUnits。 */
  explanationUnits?: boolean;
  /** 本次运行使用的作者链路；缺省 legacy。 */
  stagingMode?: "legacy" | "scene-staging";
  /** 编译产物是否通过。 */
  compiledOk?: boolean;
  /** Answer 产物标识；正文写在 run 目录的 answer.json。 */
  answer?: { id: string; contentHash: string };
  /** 领域 profile id。 */
  domain?: string;
  /** 领域展示标签。 */
  label?: string;
  model?: string;
  /** 路由决策（模型选择/关键词兜底）。 */
  routing?: unknown;
  /** 本次运行覆盖的练习策略；现算时复用，保证题型一致。 */
  practice?: PracticePolicy;
  /** 本次运行是否强制开启通用物体场景。 */
  objects?: boolean;
  /** 动画时长（ms）。 */
  durationMs?: number;
  /** 生成耗时统计（发起 → 编译完成；同时写入 run 目录的 timing.json）。 */
  timing?: GenerationTiming;
  /** 失败原因（若有）。 */
  error?: string;
  stages?: RunStageSummary[];
  /** 覆盖检查结果（只报告；是否据此拒绝发布见 coverageGate）。 */
  coverage?: { status: "pass" | "fail"; errors: number };
  /**
   * 先播后补的增强状态：pending = 首个版本已交付、增强阶段还在跑；failed = 增强失败，课程保持首个版本。
   * 非 done 时历史现算要去掉这些阶段（它们没有可复用的产物）。
   */
  enhancement?: { status: "pending" | "done" | "failed"; stages: string[]; error?: string };
  /** 最近一次发布尝试的结果；当前版本仍从 PublicationStore 读取。 */
  publish?: { commit: PublishCommit; error?: string };
  /** 旧字段，兼容旧 meta；新写入使用 publish.error。 */
  buildError?: string;
  /** 手动收藏的运行不参与自动清理。 */
  pinned?: boolean;
}

/** 仓库根（相对本模块定位），保证从任意 cwd 启动（CLI / vite dev）都写到同一处 ai-runs。 */
const REPO_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "../..");
export const AI_RUNS_DIR = join(REPO_ROOT, "ai-runs");
const INDEX_FILE = "index.json";

export function runDir(runId: string, baseDir: string = AI_RUNS_DIR): string {
  return join(baseDir, runId);
}

/** 写 run 文件夹内的 `meta.json`（人类可读标识）。 */
export function writeRunMeta(meta: RunMeta, baseDir: string = AI_RUNS_DIR): void {
  const dir = runDir(meta.runId, baseDir);
  mkdirSync(dir, { recursive: true });
  writeFileSync(join(dir, "meta.json"), JSON.stringify(meta, null, 2), "utf-8");
}

/** 读取单个 run 的 meta.json；不存在或损坏时返回 undefined。 */
export function readRunMeta(runId: string, baseDir: string = AI_RUNS_DIR): RunMeta | undefined {
  const path = join(runDir(runId, baseDir), "meta.json");
  if (!existsSync(path)) return undefined;
  const meta = readJson(path);
  return isRecord(meta) ? ({ ...(meta as unknown as RunMeta), runId } as RunMeta) : undefined;
}

/** 读取历史（新→旧）。索引只作为旧数据兼容，当前以各 run 的 meta.json 为准。 */
export function readRunHistory(baseDir: string = AI_RUNS_DIR): RunMeta[] {
  if (!existsSync(baseDir)) return [];
  const byId = new Map<string, RunMeta>();
  for (const entry of readIndex(baseDir)) byId.set(entry.runId, entry);
  for (const runId of listRunIds(baseDir)) {
    const meta = readJson(join(baseDir, runId, "meta.json"));
    if (isRecord(meta)) byId.set(runId, { ...(meta as unknown as RunMeta), runId });
  }
  return [...byId.values()].sort((a, b) => b.createdAt.localeCompare(a.createdAt) || b.runId.localeCompare(a.runId));
}

/** 旧版索引：只读，用于兼容没有 meta.json 的历史运行。 */
function readIndex(baseDir: string): RunMeta[] {
  const p = join(baseDir, INDEX_FILE);
  if (!existsSync(p)) return [];
  try {
    const raw = JSON.parse(readFileSync(p, "utf-8"));
    return Array.isArray(raw) ? (raw as RunMeta[]) : [];
  } catch {
    return [];
  }
}

/** 记录一次 run：写 meta.json；历史由 readRunHistory 从各 run 的 meta 重建。 */
export function recordRun(meta: RunMeta, baseDir: string = AI_RUNS_DIR): void {
  writeRunMeta(meta, baseDir);
}


/** 列出 ai-runs 下合法的 run 目录名；目录不存在时返回空。 */
export function listRunIds(baseDir: string = AI_RUNS_DIR): string[] {
  if (!existsSync(baseDir)) return [];
  return readdirSync(baseDir, { withFileTypes: true })
    .filter((entry) => entry.isDirectory() && isSafeRunId(entry.name))
    .map((entry) => entry.name);
}

/* ---- 历史播放（供播放器「AI 历史」读取已生成的运行） ---- */

function readJson(path: string): unknown {
  try {
    return JSON.parse(readFileSync(path, "utf-8")) as unknown;
  } catch {
    return undefined;
  }
}

function isRecord(v: unknown): v is Record<string, unknown> {
  return typeof v === "object" && v !== null && !Array.isArray(v);
}

/**
 * 一次运行能怎么打开（历史列表、播放器接口、现算共用这一个判定）：
 * live = 按当前代码现算（有运行清单 + meta.json：现算要从 meta 读问题与领域）；
 * snapshot = 只有保存的 playable.json（旧运行）；undefined = 打不开。
 */
export function runAccess(runId: string, baseDir: string = AI_RUNS_DIR): "live" | "snapshot" | undefined {
  if (!isSafeRunId(runId)) return undefined;
  const dir = join(baseDir, runId);
  const meta = readRunMeta(runId, baseDir);
  if (meta?.kind === "answer") return undefined;
  if (existsSync(join(dir, "runs", `${runId}.json`)) && existsSync(join(dir, "meta.json"))) return "live";
  if (existsSync(join(dir, "playable.json"))) return "snapshot";
  return undefined;
}

/** 安全 run id：只允许单段、无路径分隔、不以 . / _ 开头（内部目录）。 */
export function isSafeRunId(id: string): boolean {
  return Boolean(id) && !id.startsWith(".") && !id.startsWith("_") && /^[\p{L}\p{N}._-]+$/u.test(id);
}

/** 为一个 run 目录解析标识（meta.json → summary.json → 目录名兜底）。 */
function identify(baseDir: string, runId: string, indexById: Map<string, RunMeta>): RunMeta {
  const indexed = indexById.get(runId);
  if (indexed) return indexed;

  const meta = readJson(join(baseDir, runId, "meta.json"));
  if (isRecord(meta)) return { ...(meta as unknown as RunMeta), runId };

  const summary = readJson(join(baseDir, runId, "summary.json"));
  let createdAt = new Date().toISOString();
  try {
    createdAt = statSync(join(baseDir, runId)).mtime.toISOString();
  } catch {
    // ignore
  }
  if (isRecord(summary)) {
    return {
      runId,
      source: "offline",
      question: typeof summary.question === "string" ? summary.question : runId,
      createdAt,
      status: typeof summary.status === "string" ? summary.status : "?",
      ...(typeof summary.compiledOk === "boolean" ? { compiledOk: summary.compiledOk } : {}),
    };
  }
  return { runId, source: "offline", question: runId, createdAt, status: "?" };
}

/** 列出可播放的历史运行（新→旧）：有运行清单或 `playable.json` 快照的目录。 */
export function listPlayableRuns(baseDir: string = AI_RUNS_DIR): RunMeta[] {
  if (!existsSync(baseDir)) return [];
  const indexById = new Map(readRunHistory(baseDir).map((entry) => [entry.runId, entry]));
  return listRunIds(baseDir)
    .filter((runId) => runAccess(runId, baseDir) !== undefined)
    .map((runId) => identify(baseDir, runId, indexById))
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
}

/** 列出文本回答运行（新→旧）；playable 历史不包含它们。 */
export function listAnswerRuns(baseDir: string = AI_RUNS_DIR): RunMeta[] {
  return readRunHistory(baseDir)
    .filter((meta) => meta.kind === "answer")
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
}

/** 读取 answer.json；不存在或损坏时返回 undefined。 */
export function readRunAnswer(runId: string, baseDir: string = AI_RUNS_DIR): AnswerDocument | undefined {
  if (!isSafeRunId(runId)) return undefined;
  const root = resolve(baseDir);
  const file = resolve(root, runId, "answer.json");
  if (!file.startsWith(root + sep)) return undefined;
  const data = readJson(file);
  return isRecord(data) && data.schemaVersion === "answer/1" ? (data as unknown as AnswerDocument) : undefined;
}

/** 读取某次历史运行的 playable JSON 字符串（带路径穿越防护）。 */
export function readRunPlayable(runId: string, baseDir: string = AI_RUNS_DIR): string | undefined {
  if (!isSafeRunId(runId)) return undefined;
  const root = resolve(baseDir);
  const file = resolve(root, runId, "playable.json");
  if (!file.startsWith(root + sep)) return undefined;
  if (!existsSync(file)) return undefined;
  try {
    return readFileSync(file, "utf-8");
  } catch {
    return undefined;
  }
}
