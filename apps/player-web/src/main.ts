import "../../../assets/fonts/stage-fonts.css";
import "katex/dist/katex.min.css";
import { THEME_PRESETS } from "@aniany/renderer-web";
import type { AnswerDocument } from "@aniany/contracts";
import { demoPlayables } from "./demo-playable";
import { mountAnswerView } from "./answer-view";
import { mountHistoryPanel, type PlayableAudio } from "./history-panel";
import { Player, formatClock } from "./player";
import { timingDetail, timingSummary, type GenerationTiming } from "./timing";

/**
 * 播放器演示页：案例列表、AI 生成、AI 历史。播放由 Player（player.ts）负责。
 * 只依赖 runtime playable + renderer。
 */

const byId = <T extends HTMLElement = HTMLElement>(id: string) => document.getElementById(id) as T;

const caseSelect = byId<HTMLSelectElement>("case");
const genForm = byId<HTMLFormElement>("genForm");
const genMode = byId<HTMLSelectElement>("genMode");
const genUnits = byId<HTMLInputElement>("genUnits");
const genQuestion = byId<HTMLInputElement>("genQuestion");
const genDocument = byId<HTMLInputElement>("genDocument");
const genButton = byId<HTMLButtonElement>("genButton");
const genStatus = byId("genStatus");

/** 仅本地案例兜底 id；服务端 runId 才是运行目录身份。 */
function localCaseId(): string {
  return typeof crypto.randomUUID === "function" ? `local-${crypto.randomUUID()}` : `local-${Date.now()}`;
}

interface CaseItem {
  id: string;
  question: string;
  playable: string;
  /** AI 生成的本地 run id（ai-runs/<runId>/），用于历史标识。 */
  runId?: string;
  buildId?: string;
  playableId?: string;
  label?: string;
  model?: string;
  createdAt?: string;
  audioUrl?: string;
  audioStatus?: PlayableAudio["status"];
}

const builtInCases: CaseItem[] = demoPlayables.map((item) => ({ id: item.id, question: item.question, playable: item.playable }));

/** 会话内 AI 生成/历史加载的案例上限（持久化由服务器 ai-runs 负责）。 */
const MAX_AI_CASES = 8;

/** 本次会话内新生成的案例（服务器已落盘，刷新后从「AI 历史」重新加载）。 */
let generatedCases: CaseItem[] = [];
/** 从服务器 ai-runs 历史加载的案例（仅内存）。 */
let serverCases: CaseItem[] = [];
let cases: CaseItem[] = [];
function rebuildCases(): void {
  cases = [...generatedCases, ...serverCases, ...builtInCases];
}
rebuildCases();

/**
 * 播放器全局设置（尚未接设置面板 / 本地存储）。
 * pauseOnReveal：点开界面层内容（如左上角知识点）时是否暂停播放，默认不暂停。
 */
const playerSettings = { pauseOnReveal: false };

const player = new Player(
  {
    stage: byId("stage"),
    stageFrame: byId("stageFrame"),
    theatre: document.querySelector(".theatre") as HTMLElement,
    transport: byId("transport"),
    scrubWrap: document.querySelector(".scrub") as HTMLElement,
    playBtn: byId<HTMLButtonElement>("play"),
    scrub: byId<HTMLInputElement>("scrubber"),
    scrubProgress: byId("scrubProgress"),
    ticks: byId("ticks"),
    chapterLabels: byId("chapterLabels"),
    clock: byId("clock"),
    prevBtn: byId<HTMLButtonElement>("previousChapter"),
    nextBtn: byId<HTMLButtonElement>("nextChapter"),
    rateSelect: byId<HTMLSelectElement>("rate"),
    fullscreenBtn: byId<HTMLButtonElement>("fullscreen"),
    compatNotice: byId("compatNotice"),
    compatText: byId("compatText"),
    compatClose: byId<HTMLButtonElement>("compatClose"),
  },
  cases[0]!.playable,
  {
    // 试看主题：地址栏 ?theme=blackboard 覆盖课程自带的主题；不给或未知时按课程的 theme.id。
    theme: THEME_PRESETS[new URLSearchParams(location.search).get("theme") ?? ""],
    pauseOnReveal: () => playerSettings.pauseOnReveal,
  }
);

const audioPolls = new Set<string>();

function loadCase(id: string, poll = true): void {
  const item = cases.find((x) => x.id === id);
  if (!item) return;
  player.load(item.playable, item.audioUrl);
  if (poll && item.runId && item.audioStatus !== "ready" && item.audioStatus !== "none") void pollAudio(item);
}

function applyAudio(item: CaseItem, audio: PlayableAudio | undefined): void {
  if (!audio) return;
  item.audioStatus = audio.status;
  if (audio.status === "ready" && audio.url) item.audioUrl = audio.url;
}

/** 语音在后台合成时轮询状态；同一案例只跑一个轮询。 */
async function pollAudio(item: CaseItem): Promise<void> {
  const runId = item.runId;
  if (!runId || audioPolls.has(item.id)) return;
  audioPolls.add(item.id);
  let attempts = 0;
  const tick = async (): Promise<void> => {
    attempts += 1;
    try {
      const params = new URLSearchParams({ runId });
      if (item.playableId) params.set("playableId", item.playableId);
      const res = await fetch(`/api/runs/audio?${params.toString()}`);
      const data = (await res.json()) as { ok?: boolean; audio?: PlayableAudio; error?: string };
      if (!res.ok) {
        audioPolls.delete(item.id);
        return;
      }
      if (data.ok && data.audio) {
        item.audioStatus = data.audio.status;
        if (data.audio.status === "ready" && data.audio.url) {
          item.audioUrl = data.audio.url;
          if (caseSelect.value === item.id) {
            player.setAudio(data.audio.url);
            if (genStatus.textContent.includes("语音生成中…")) {
              genStatus.textContent = genStatus.textContent.replace("语音生成中…", "语音已就绪");
            }
          }
          audioPolls.delete(item.id);
          return;
        }
        if (data.audio.status === "failed" || data.audio.status === "none") {
          audioPolls.delete(item.id);
          return;
        }
      }
    } catch {
      // 网络抖动继续重试。
    }
    if (attempts >= 200) {
      audioPolls.delete(item.id);
      return;
    }
    window.setTimeout(() => void tick(), 1500);
  };
  void tick();
}

function rebuildCaseOptions(selectedId?: string): void {
  caseSelect.replaceChildren();
  for (const item of cases) {
    const opt = document.createElement("option");
    opt.value = item.id;
    opt.textContent = item.question;
    caseSelect.appendChild(opt);
  }
  if (selectedId) caseSelect.value = selectedId;
}

caseSelect.onchange = () => loadCase(caseSelect.value);

/** 生成接口的事件（先播后补：preview → final；出错为 error）。 */
interface GenerateEvent {
  type?: "preview" | "final" | "error";
  ok?: boolean;
  error?: string;
  playable?: string;
  runId?: string;
  buildId?: string;
  playableId?: string;
  buildError?: string;
  commit?: "published" | "meta-only" | "pointer-failed";
  model?: string;
  duration?: number;
  kind?: string;
  label?: string;
  timing?: GenerationTiming;
  enhancement?: { status: "pending" | "done" | "failed"; stages: string[]; error?: string };
  audio?: PlayableAudio;
  explanationUnitsFallback?: string;
  /** mixed 运行同时返回文本回答。 */
  answer?: AnswerDocument;
}

/** 文本回答接口的响应。 */
interface AnswerEvent {
  ok?: boolean;
  error?: string;
  runId?: string;
  question?: string;
  model?: string;
  answer?: AnswerDocument;
}

/** 逐行读取 NDJSON 响应；非流式的错误响应（一行 JSON）也按一个事件读出。 */
async function* readEvents(response: Response): AsyncGenerator<GenerateEvent> {
  if (!response.body) return;
  const reader = response.body.pipeThrough(new TextDecoderStream()).getReader();
  let buffer = "";
  for (;;) {
    const { value, done } = await reader.read();
    buffer += value ?? "";
    const lines = buffer.split("\n");
    buffer = done ? "" : (lines.pop() ?? "");
    for (const line of lines) if (line.trim()) yield JSON.parse(line) as GenerateEvent;
    if (done) return;
  }
}

function generatedSummary(data: GenerateEvent): string {
  const enhancement =
    data.enhancement?.status === "pending" ? " · 画面增强生成中…" : data.enhancement?.status === "failed" ? " · 画面增强失败，保持当前版本" : data.enhancement?.status === "done" ? " · 画面增强已补上" : "";
  const fallback = data.explanationUnitsFallback ? " · 解释单元版本编译失败，已自动回退" : "";
  const audio =
    data.audio?.status === "pending"
      ? " · 语音生成中…"
      : data.audio?.status === "ready"
        ? " · 语音已就绪"
        : data.audio?.status === "failed"
          ? " · 语音生成失败"
          : "";
  return `已生成并播放 · ${data.label ?? data.kind ?? "通用"}${data.model ? ` · ${data.model}` : ""}${data.duration ? ` · ${formatClock(data.duration)}` : ""}${data.timing ? ` · ${timingSummary(data.timing)}` : ""}${enhancement}${audio}${fallback}`;
}

genMode.onchange = () => {
  const answerMode = genMode.value === "answer";
  const mixedMode = genMode.value === "mixed";
  genQuestion.placeholder = answerMode
    ? "输入问题，或选择 Markdown / 文本文档总结"
    : mixedMode
      ? "输入问题，或选择 Markdown / 文本文档；同时生成答案和动画"
      : "输入题目，或选择 Markdown / 文本文档生成单集";
  genButton.textContent = answerMode ? "文本回答" : mixedMode ? "答案+动画" : "AI 生成";
};

genDocument.onchange = () => {
  const file = genDocument.files?.[0];
  if (file) genStatus.textContent = `已选择文档：${file.name}`;
};

async function selectedDocument(): Promise<{ title: string; text: string; format: "text" | "markdown" } | undefined> {
  const file = genDocument.files?.[0];
  if (!file) return undefined;
  return { title: file.name, text: await file.text(), format: /\.(md|markdown)$/i.test(file.name) ? "markdown" : "text" };
}

async function submitAnswer(question: string): Promise<void> {
  const document = await selectedDocument();
  if (!question && !document) {
    genStatus.textContent = "请输入问题或选择文档";
    genStatus.className = "gen-status error";
    return;
  }
  genButton.disabled = true;
  genStatus.textContent = "回答中…";
  genStatus.className = "gen-status";
  try {
    const response = await fetch("/api/answer", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ ...(question ? { question } : {}), ...(document ? { document } : {}) }),
    });
    const data = (await response.json()) as AnswerEvent;
    if (!response.ok || !data.ok || !data.answer) throw new Error(data.error ?? `回答失败（HTTP ${response.status}）`);
    player.setPlaying(false);
    answerView.open(
      {
        runId: data.runId ?? localCaseId(),
        kind: "answer",
        question: data.question ?? question ?? document?.title ?? "文本回答",
        ...(data.model ? { model: data.model } : {}),
        createdAt: new Date().toISOString(),
      },
      data.answer
    );
    genStatus.textContent = `已生成文本回答${data.model ? ` · ${data.model}` : ""}`;
    genStatus.className = "gen-status ok";
  } catch (err) {
    genStatus.textContent = `失败：${err instanceof Error ? err.message : String(err)}`;
    genStatus.className = "gen-status error";
  } finally {
    genButton.disabled = false;
  }
}

genForm.onsubmit = async (event) => {
  event.preventDefault();
  const question = genQuestion.value.trim();
  if (genMode.value === "answer") return submitAnswer(question);
  const mixed = genMode.value === "mixed";
  const document = await selectedDocument();
  if (!question && !document) return;
  genButton.disabled = true;
  genStatus.textContent = "生成中…（知识抽取 + 解释单元 + FigurePlan + 编排，可能比之前久一点）";
  genStatus.className = "gen-status";
  try {
    const response = await fetch("/api/generate", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        ...(question ? { question } : {}),
        ...(document ? { document } : {}),
        ...(mixed ? { mixed: true } : {}),
        explanationUnits: genUnits.checked,
        progressive: true,
      }),
    });
    let item: CaseItem | undefined;
    let answerShown = false;
    for await (const data of readEvents(response)) {
      if (data.type === "error" || !data.ok || !data.playable) throw new Error(data.error ?? `生成失败（HTTP ${response.status}）`);
      if (!item) {
        item = {
          id: data.runId ?? localCaseId(),
          runId: data.runId,
          ...(data.buildId ? { buildId: data.buildId } : {}),
          ...(data.playableId ? { playableId: data.playableId } : {}),
          question: `AI · ${question || document?.title || "文档"}`,
          playable: data.playable,
          label: data.label,
          model: data.model,
          createdAt: new Date().toISOString(),
          ...(data.audio?.status === "ready" && data.audio.url ? { audioUrl: data.audio.url } : {}),
          ...(data.audio ? { audioStatus: data.audio.status } : {}),
        };
        generatedCases = [item, ...generatedCases].slice(0, MAX_AI_CASES);
        rebuildCases();
        rebuildCaseOptions(item.id);
        loadCase(item.id, data.type !== "preview");
        player.setPlaying(true);
      } else {
        if (data.buildId) item.buildId = data.buildId;
        if (data.playableId) item.playableId = data.playableId;
        const playableChanged = data.playable !== item.playable;
        if (playableChanged) {
          item.playable = data.playable;
          item.audioUrl = undefined;
          item.audioStatus = undefined;
        }
        applyAudio(item, data.audio);
        if (playableChanged) {
          // 新版本：案例里换成新版本；正在看这节课时原地换（保持进度），没在看就等切回来时再加载。
          if (caseSelect.value === item.id) player.replace(data.playable, item.audioUrl);
        } else if (data.audio?.status === "ready" && item.audioUrl && caseSelect.value === item.id) {
          player.setAudio(item.audioUrl);
        }
        if (data.audio?.status === "pending") void pollAudio(item);
      }
      if (mixed && data.answer && !answerShown) {
        answerShown = true;
        player.setPlaying(false);
        answerView.open(
          {
            runId: item.runId ?? item.id,
            kind: "mixed",
            question: item.question,
            ...(item.model ? { model: item.model } : {}),
            createdAt: item.createdAt,
          },
          data.answer
        );
      }
      genStatus.textContent = generatedSummary(data);
      genStatus.title = [data.timing ? timingDetail(data.timing) : "", data.enhancement?.error ?? "", data.buildError ? `发布记录失败：${data.buildError}` : data.commit === "pointer-failed" ? "发布指针未切换" : ""].filter(Boolean).join("\n");
      genStatus.className = "gen-status ok";
    }
    if (!item) throw new Error(`生成失败（HTTP ${response.status}）`);
  } catch (err) {
    genStatus.textContent = `失败：${err instanceof Error ? err.message : String(err)}`;
    genStatus.className = "gen-status error";
  } finally {
    genButton.disabled = false;
  }
};

/* ---- 「AI 历史」：读取 ai-runs 里已生成的运行，直接播放 ---- */

const answerView = mountAnswerView({
  dialog: byId<HTMLDialogElement>("answerDialog"),
  title: byId("answerTitle"),
  meta: byId("answerMeta"),
  body: byId("answerBody"),
  close: byId<HTMLButtonElement>("answerClose"),
});

mountHistoryPanel(
  {
    toggle: byId<HTMLButtonElement>("historyToggle"),
    panel: byId("historyPanel"),
    list: byId<HTMLOListElement>("historyList"),
    status: byId("historyStatus"),
    refresh: byId<HTMLButtonElement>("historyRefresh"),
    close: byId<HTMLButtonElement>("historyClose"),
  },
  (run, playable, version) => {
    const item: CaseItem = {
      id: `hist-${run.runId}`,
      runId: run.runId,
      ...(version.buildId ? { buildId: version.buildId } : {}),
      ...(version.playableId ? { playableId: version.playableId } : {}),
      question: `历史 · ${run.question}`,
      playable,
      label: run.label,
      model: run.model,
      createdAt: run.createdAt,
      ...(version.audio?.status === "ready" && version.audio.url ? { audioUrl: version.audio.url } : {}),
      ...(version.audio ? { audioStatus: version.audio.status } : {}),
    };
    serverCases = [item, ...serverCases.filter((c) => c.id !== item.id)].slice(0, MAX_AI_CASES);
    rebuildCases();
    rebuildCaseOptions(item.id);
    loadCase(item.id);
    player.setPlaying(true);
    genStatus.textContent = `已从历史加载 · ${run.label ?? run.domain ?? "通用"}${run.model ? ` · ${run.model}` : ""}`;
    genStatus.className = "gen-status ok";
  },
  (run, answer) => {
    player.setPlaying(false);
    answerView.open(run, answer);
    genStatus.textContent = `已打开文本回答 · ${run.model ?? "通用"}`;
    genStatus.className = "gen-status ok";
  }
);

rebuildCaseOptions(cases[0]!.id);
player.start();
