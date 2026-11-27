/**
 * 画面必要性摸底：按当前代码现算若干运行，逐分镜标出「画面没有比旁白多给信息」的信号，供人判断先改什么。
 *
 * 用法：pnpm audit-visuals <runId...>            # 运行在 ai-runs/ 下
 *       pnpm audit-visuals --eval <eval-*.json>  # 取评测报告里的全部运行
 * 输出：控制台摘要 + ai-runs/audit-visuals-<时间>.md（逐分镜明细）。
 *
 * 只读、不调用模型；信号是启发式的，用于缩小人工查看范围，不作质量判定：
 * - 复读：分镜新出现的卡片文字与旁白基本相同（同一句话画面、字幕各一遍）；
 * - 笼统关系：画出来的关系边全是同一个笼统类型（如「依赖」），边上没有信息；
 * - 定义串讲：知识点步骤里逐个念概念定义的分镜；
 * - 静止：分镜里画面没有任何新内容或变化，只有旁白在走；
 * - 对象单卡 / 对象无实体：通用物体场景少于两张卡，或卡片 id 既不是实体也不是步骤；
 * - 情景面板：逐个列出实体（类型：名称）与关系词，供人看题材是否合适；计算类课程单独标出。
 */
import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import type { CompiledArtifact, ContentModel, DirectionPlan, SceneRepresentation } from "@aniany/contracts";
import { recomputeRun } from "./lib/live-run";
import { AI_RUNS_DIR } from "./lib/run-history";

/** 边上不带信息的关系类型（只说「有关」，不说怎么有关）。 */
const GENERIC_RELATION_KINDS = new Set(["depends"]);
/** 收集卡片文字时跳过的字段（标识、样式、引用）。 */
const NON_TEXT_KEYS = new Set(["id", "kind", "componentType", "tone", "fromRef", "toRef", "mode", "stepRef", "entity", "from", "to", "styleToken", "token"]);

interface BeatAudit {
  sceneId: string;
  beatId: string;
  stepKind: string;
  seconds: number;
  narration: string;
  components: string[];
  /** 本拍的部件出现 / 聚光灯变化数量；没有新节点时也能说明画面在动。 */
  changes: number;
  flags: string[];
}

interface LessonAudit {
  runId: string;
  question: string;
  contentKind: string;
  seconds: number;
  beats: BeatAudit[];
  panels: string[];
  gaps: string[];
  fallbackNotes: string[];
  stepCards: number;
  stepDetails: number;
  timelineEvents: number;
  compareColumns: number;
  cornerOverlays: number;
}

const normalize = (text: string) => text.replace(/[\s，。、：；！？,.:;!?「」“”"'（）()]/g, "");

function texts(value: unknown, out: string[] = []): string[] {
  if (typeof value === "string") out.push(value);
  else if (Array.isArray(value)) for (const item of value) texts(item, out);
  else if (value && typeof value === "object") for (const [key, item] of Object.entries(value)) if (!NON_TEXT_KEYS.has(key)) texts(item, out);
  return out;
}

/** 卡片文字是否在复读旁白：任一段较长的文字与旁白互相包含，或这些文字覆盖了旁白的大部分。 */
function repeatsNarration(props: unknown, narration: string): boolean {
  const said = normalize(narration);
  if (said.length < 8) return false;
  const pieces = texts(props).map(normalize).filter((piece) => piece.length >= 8);
  if (pieces.some((piece) => said.includes(piece) || piece.includes(said))) return true;
  const covered = pieces.filter((piece) => said.includes(piece)).reduce((sum, piece) => sum + piece.length, 0);
  return covered / said.length >= 0.6;
}

/** 通用物体场景的卡片 id；不是 objects 节点返回 undefined。 */
function objectItemIds(props: Record<string, unknown>): string[] | undefined {
  if (props.schemaVersion !== "object-scene/1" || !Array.isArray(props.items)) return undefined;
  return props.items.flatMap((item) => (item && typeof item === "object" && typeof (item as { id?: unknown }).id === "string" ? [(item as { id: string }).id] : []));
}

function genericRelations(props: Record<string, unknown>): boolean {
  const relations = props.relations as Array<{ kind?: string }> | undefined;
  if (!relations || relations.length < 2 || props.mode === "concept") return false;
  return relations.every((relation) => relation.kind !== undefined && GENERIC_RELATION_KINDS.has(relation.kind));
}

/** 参考卡片是否真的把概念定义画出来；diagram / compact 只画结构，不算定义串讲。 */
function showsDefinitions(scene: SceneRepresentation["document"]["scenes"][number]): boolean {
  return scene.nodes.some((node) => {
    if (node.layoutIntent?.region !== "board") return false;
    const concepts = (node.props as { concepts?: Array<{ description?: unknown }> }).concepts;
    return Array.isArray(concepts) && concepts.some((concept) => typeof concept.description === "string" && concept.description.trim().length > 0);
  });
}

async function auditRun(runId: string): Promise<LessonAudit> {
  const { manifest, store } = await recomputeRun(runId);
  const read = async <T>(stageId: string) => (manifest.outputs[stageId] ? ((await store.read(manifest.outputs[stageId]!)).payload as T) : undefined);
  const contentModel = await read<ContentModel>("content-model");
  const direction = await read<DirectionPlan>("direction");
  const representation = await read<SceneRepresentation>("composition");
  const compiled = await read<CompiledArtifact>("compile");
  if (!direction || !representation || !compiled) throw new Error(`${runId}：现算没有得到导演 / 组合 / 编译结果`);
  const gaps = representation.compositionReport.capabilityGaps ?? [];
  const fallbackNotes = (representation.compositionReport.selectionNotes ?? []).filter((note) => /→\s*(visual\.)?text|没有实现|回退/.test(note));
  const playable = JSON.parse(compiled.playable) as { duration: number; timeline: Array<{ kind: string; beatId: string; at: number }> };

  const starts = new Map<string, number>();
  for (const entry of playable.timeline) if (entry.kind === "narration") starts.set(entry.beatId, Math.min(starts.get(entry.beatId) ?? Infinity, entry.at));
  const ordered = [...starts.entries()].sort((a, b) => a[1] - b[1]);
  const secondsOf = new Map(ordered.map(([beatId, start], i) => [beatId, ((ordered[i + 1]?.[1] ?? playable.duration) - start) / 1000]));
  const movingBeats = new Map<string, number>();
  for (const entry of playable.timeline) if (entry.kind !== "narration") movingBeats.set(entry.beatId, (movingBeats.get(entry.beatId) ?? 0) + 1);
  const stepKind = new Map((contentModel?.steps ?? []).map((step) => [step.id, step.kind ?? "?"]));
  const semanticIds = new Set([...(contentModel?.entities ?? []).map((entity) => entity.id), ...stepKind.keys()]);
  const directedBeats = new Map(direction.scenes.flatMap((scene) => scene.beats.map((beat) => [beat.id, beat] as const)));

  const beats: BeatAudit[] = [];
  const panels: string[] = [];
  for (const scene of representation.document.scenes) {
    const definitionsShown = showsDefinitions(scene);
    scene.beats.forEach((beat, index) => {
      const directed = directedBeats.get(beat.id);
      const kind = directed ? (stepKind.get(directed.contentStepRef) ?? "?") : "?";
      const fresh = scene.nodes.filter((node) => node.beatId === beat.id);
      const flags: string[] = [];
      const narration = beat.narration.text;
      if (fresh.some((node) => node.layoutIntent?.region !== "overlay" && repeatsNarration(node.props, narration))) flags.push("复读");
      if (fresh.some((node) => genericRelations(node.props as Record<string, unknown>))) flags.push("笼统关系");
      if (kind === "knowledge" && directed && (directed.visual.emphasisRefs ?? []).length > 0 && definitionsShown) flags.push("定义串讲");
      for (const node of fresh) {
        const items = objectItemIds(node.props as Record<string, unknown>);
        if (!items) continue;
        if (items.length < 2) flags.push("对象单卡");
        if (!items.some((id) => semanticIds.has(id))) flags.push("对象无实体");
      }
      // 以编译后的时间轴为准：这一拍里除旁白外没有任何条目（出现、补间、高亮、动作……）才算静止。
      if (index > 0 && (movingBeats.get(beat.id) ?? 0) === 0) flags.push("静止");
      for (const node of fresh.filter((n) => n.layoutIntent?.region === "overlay")) {
        const visual = node.props as { entities?: Array<{ kind: string; label: string }>; relations?: Array<{ label?: string }> };
        const entities = (visual.entities ?? []).map((e) => `${e.kind}:${e.label}`).join("，");
        const words = (visual.relations ?? []).map((r) => r.label ?? "—").join("，");
        panels.push(`${beat.id}｜实体 ${entities}｜关系 ${words}`);
        flags.push(contentModel?.kind === "computed" ? "情景面板(计算类)" : "情景面板");
      }
      beats.push({
        sceneId: scene.id,
        beatId: beat.id,
        stepKind: kind,
        seconds: secondsOf.get(beat.id) ?? 0,
        narration,
        components: fresh.map((n) => n.componentType),
        changes: (beat.partChanges?.length ?? 0) + (beat.spotlight?.length ?? 0),
        flags,
      });
    });
  }
  let stepCards = 0;
  let stepDetails = 0;
  let timelineEvents = 0;
  let compareColumns = 0;
  let cornerOverlays = 0;
  for (const scene of representation.document.scenes) {
    for (const node of scene.nodes) {
      const props = node.props as { detail?: unknown; events?: unknown[]; columns?: unknown[] };
      if (node.componentType === "procedure-step") {
        stepCards += 1;
        if (typeof props.detail === "string") stepDetails += 1;
      }
      if (node.componentType === "timeline") timelineEvents += Array.isArray(props.events) ? props.events.length : 0;
      if (node.componentType === "compare") compareColumns += Array.isArray(props.columns) ? props.columns.length : 0;
      if (node.layoutIntent?.overlaySlot === "bottom-left") cornerOverlays += 1;
    }
  }
  const meta = JSON.parse(readFileSync(join(AI_RUNS_DIR, runId, "meta.json"), "utf-8")) as { question: string };
  return {
    runId,
    question: meta.question,
    contentKind: contentModel?.kind ?? "?",
    seconds: playable.duration / 1000,
    beats,
    panels,
    gaps,
    fallbackNotes,
    stepCards,
    stepDetails,
    timelineEvents,
    compareColumns,
    cornerOverlays,
  };
}

function share(lesson: LessonAudit, pick: (beat: BeatAudit) => boolean): string {
  const seconds = lesson.beats.filter(pick).reduce((sum, beat) => sum + beat.seconds, 0);
  return seconds > 0 ? `${Math.round(seconds)}s（${Math.round((seconds / lesson.seconds) * 100)}%）` : "—";
}

function report(lessons: LessonAudit[]): string {
  const count = (lesson: LessonAudit, flag: string) => lesson.beats.filter((beat) => beat.flags.some((f) => f.startsWith(flag))).length;
  const componentCount = (lesson: LessonAudit, type: string) => lesson.beats.filter((beat) => beat.components.includes(type)).length;
  const objectCount = (lesson: LessonAudit) => componentCount(lesson, "objects");
  const fallbackCell = (lesson: LessonAudit) =>
    lesson.fallbackNotes.length === 0 && lesson.gaps.length === 0
      ? "—"
      : `${lesson.fallbackNotes.length}${lesson.gaps.length > 0 ? ` / ${lesson.gaps.length} 缺口` : ""}`;
  const lines = [
    "# 画面必要性摸底",
    "",
    "| 运行 | 题目 | 类型 | 时长 | 知识点 | 物体场景 | 流程图 | 定义串讲 | 复读 | 静止 | 笼统关系 | 情景面板 | 步骤卡（详情） | 时间轴事件 | 对比栏 | 角落浮层 | 视觉回退 |",
    "|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|",
    ...lessons.map((l) =>
      `| ${l.runId} | ${l.question.slice(0, 18)} | ${l.contentKind} | ${Math.round(l.seconds)}s | ${share(l, (b) => b.stepKind === "knowledge")} | ${objectCount(l)} | ${componentCount(l, "flowchart")} | ${share(l, (b) => b.flags.includes("定义串讲"))} | ${count(l, "复读")} | ${count(l, "静止")} | ${count(l, "笼统关系")} | ${count(l, "情景面板")} | ${l.stepCards}（${l.stepDetails}） | ${l.timelineEvents} | ${l.compareColumns} | ${l.cornerOverlays} | ${fallbackCell(l)} |`
    ),
    "",
  ];
  for (const lesson of lessons) {
    lines.push(`## ${lesson.runId} ${lesson.question}`, "", `类型 ${lesson.contentKind} · ${Math.round(lesson.seconds)}s`, "");
    for (const beat of lesson.beats) {
      lines.push(`- ${beat.sceneId}/${beat.beatId} [${beat.stepKind}] ${beat.seconds.toFixed(1)}s ${beat.components.join("+") || (beat.changes > 0 ? `部件变化×${beat.changes}` : "（无新画面）")}${beat.flags.length ? ` **${beat.flags.join(" ")}**` : ""}`);
      lines.push(`  - 旁白：${beat.narration}`);
    }
    if (lesson.panels.length > 0) lines.push("", "情景面板：", ...lesson.panels.map((p) => `- ${p}`));
    if (lesson.gaps.length > 0) lines.push("", "能力缺口：", ...lesson.gaps.map((gap) => `- ${gap}`));
    if (lesson.fallbackNotes.length > 0) lines.push("", "视觉回退：", ...lesson.fallbackNotes.map((note) => `- ${note}`));
    lines.push("");
  }
  return lines.join("\n");
}

const args = process.argv.slice(2);
const evalIndex = args.indexOf("--eval");
const runIds =
  evalIndex >= 0
    ? (JSON.parse(readFileSync(args[evalIndex + 1]!, "utf-8")) as Array<{ runId: string }>).map((item) => item.runId)
    : args;
if (runIds.length === 0) {
  console.error("用法：pnpm audit-visuals <runId...> | --eval <eval-*.json>");
  process.exit(1);
}
const lessons: LessonAudit[] = [];
for (const runId of runIds) {
  try {
    lessons.push(await auditRun(runId));
  } catch (err) {
    console.error(`${runId}：${err instanceof Error ? err.message : String(err)}`);
  }
}
const text = report(lessons);
const out = join(AI_RUNS_DIR, `audit-visuals-${new Date().toISOString().replace(/[:.]/g, "-").slice(0, 19)}.md`);
writeFileSync(out, text, "utf-8");
console.log(text.split("\n## ")[0]);
console.log(`明细：${out}`);
