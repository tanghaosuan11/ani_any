import type { PartSpec, Scene, TimelineEntry } from "@aniany/contracts";
import type { TermMorph } from "./term-layout";
import type { PlacedNode } from "./layout";
import { nodeBelongsToBeat } from "./beat";
import { underlayNodeId } from "./expand";
import { SceneVisibility, type SceneDisplay } from "./visibility";
import { sceneActionEntries } from "./timeline-actions";
import { termEntries, MORPH_DURATION_MS } from "./timeline-morph";
import { MIN_SENTENCE_DURATION_MS, narrationEntries, sentenceSlots } from "./timeline-narration";
import { PART_FADE_MS, partChangeEntries } from "./timeline-parts";
import { DRAW_DELAY_MS, DRAW_MS, drawInEntry, retraceEntries } from "./timeline-strokes";

export type { SceneDisplay } from "./visibility";

/**
 * 确定性编译的内部模块：timeline。
 *
 * 单一播放头 + 属性轨道；Beat 时长 = max(动作, 旁白, minDuration)。
 * 旁白按 narration.sentences 铺成「一句一句」的独立字幕条目，
 * 每句独立 at/duration；TODO: 接 TTS 后 duration 取实际朗读时长。
 * 节点 id 用 `sceneId:nodeId` 命名空间，供 playable 全局唯一引用。
 */

export interface FlatTimeline {
  entries: TimelineEntry[];
  duration: number;
  /** 各场景在全局时间轴上的区间（供相机按幕取景/硬切）。 */
  sceneSpans: Array<{ sceneId: string; start: number; end: number }>;
  /** 各 beat 在全局时间轴上的区间（供相机按 beat 取景）。 */
  beatSpans: Array<{ sceneId: string; beatId: string; start: number; end: number }>;
}

/** 翻页时上一页内容的淡出时长。 */
const PAGE_FADE_MS = 300;
/** 临时节点（随分镜）的淡入 / 淡出时长。 */
const TRANSIENT_FADE_MS = 200;

/** 旧行变淡后的不透明度与过渡时长（退到背景但仍清晰可读：一屏常有多行旧推导，太淡会显得糊）。 */
const HISTORY_OPACITY = 0.65;
const HISTORY_DIM_MS = 400;
/** 换幕交叉淡入/淡出时长（平滑过渡，不硬切）。 */
const SCENE_FADE_MS = 240;
/** 浮层段期间底层内容变淡到的不透明度（透出画布底色，相当于一层同色遮罩）与过渡时长（比浮层切换慢，显得稳）。 */
const UNDERLAY_OPACITY = 0.2;
const UNDERLAY_FADE_MS = 400;

/**
 * 部件依赖补齐：没有自己出现指令的部件，在它依赖的（有出现指令的）部件都出现后再出现。
 * partDeps 的键为「幕:节点」，值为组件声明的部件依赖；只认部件名，不认组件类型。
 */
function dependentPartEntries(
  sceneId: string,
  entries: readonly TimelineEntry[],
  partDeps: ReadonlyMap<string, readonly PartSpec[]>,
  sceneEnd: number
): TimelineEntry[] {
  const shows = new Map<string, { at: number; beatId: string }>();
  for (const entry of entries) {
    if (entry.kind === "show" && entry.sceneId === sceneId && entry.nodeId.includes("#")) shows.set(entry.nodeId, { at: entry.at, beatId: entry.beatId });
  }
  const added: TimelineEntry[] = [];
  for (const [nodeKey, specs] of partDeps) {
    if (!nodeKey.startsWith(`${sceneId}:`)) continue;
    // 依赖可能成链：重复几遍直到没有新的补齐。
    for (let pass = 0; pass < specs.length; pass++) {
      let changed = false;
      for (const spec of specs) {
        const target = `${nodeKey}#${spec.name}`;
        if (!spec.dependsOn?.length || shows.has(target)) continue;
        const deps = spec.dependsOn.map((dep) => shows.get(`${nodeKey}#${dep}`)).filter((d): d is { at: number; beatId: string } => d !== undefined);
        if (deps.length === 0) continue;
        const last = deps.reduce((a, b) => (b.at > a.at ? b : a));
        // 尽量在幕结束前出现完，但不早于依赖本身出现。
        const at = Math.max(last.at, Math.min(last.at + PART_FADE_MS, sceneEnd - PART_FADE_MS));
        shows.set(target, { at, beatId: last.beatId });
        added.push({ kind: "show", sceneId, beatId: last.beatId, nodeId: target, at, duration: PART_FADE_MS, fade: PART_FADE_MS });
        changed = true;
      }
      if (!changed) break;
    }
  }
  return added;
}

/**
 * 没有显式部件变化时，按声明顺序给内部图元补出场补间。
 * 不 show 内部部件：它们继续继承节点根的可见性；补间从幕开始就持有初始值，
 * 到各自时刻再变化，避免「先整块出现、再跳回去重画」。
 */
const AUTO_PART_STAGGER_MS = 220;

function autoPartTweens(
  sceneId: string,
  entries: readonly TimelineEntry[],
  partSpecs: ReadonlyMap<string, readonly PartSpec[]>,
  sceneEnd: number
): TimelineEntry[] {
  const nodeShows = new Map<string, { at: number; beatId: string }>();
  const hostsWithParts = new Set<string>();
  for (const entry of entries) {
    if (entry.kind !== "show" || entry.sceneId !== sceneId) continue;
    if (entry.nodeId.includes("#")) hostsWithParts.add(entry.nodeId.split("#")[0]!);
    else nodeShows.set(entry.nodeId, { at: entry.at, beatId: entry.beatId });
  }
  const added: TimelineEntry[] = [];
  for (const [host, specs] of partSpecs) {
    if (!host.startsWith(`${sceneId}:`) || hostsWithParts.has(host)) continue;
    const show = nodeShows.get(host);
    if (!show) continue;
    specs.filter((spec) => spec.enter).forEach((spec, index) => {
      const at = Math.max(
        show.at + PART_FADE_MS,
        Math.min(show.at + PART_FADE_MS + index * AUTO_PART_STAGGER_MS, sceneEnd - PART_FADE_MS)
      );
      const keyframes =
        spec.enter === "draw"
          ? [{ at: show.at, value: 0 }, { at, value: 0 }, { at: at + PART_DRAW_MS, value: 1, easing: "easeOut" as const }]
          : spec.enter === "pop"
            ? [{ at: show.at, value: PART_POP_FROM }, { at, value: PART_POP_FROM }, { at: at + PART_POP_MS, value: 1, easing: "backOut" as const }]
            : [{ at: show.at, value: 0 }, { at, value: 0 }, { at: at + PART_FADE_MS, value: 1, easing: "easeOut" as const }];
      added.push({
        kind: "tween",
        sceneId,
        beatId: show.beatId,
        nodeId: `${host}#${spec.name}`,
        property: spec.enter === "draw" ? "draw" : spec.enter === "pop" ? "scale" : "opacity",
        ...(spec.enter === "pop" && spec.origin ? { pivot: spec.origin } : {}),
        keyframes,
      });
    });
  }
  return added;
}

/** 部件出场：描边画出时长、弹出时长与起始缩放。 */
const PART_DRAW_MS = 600;
const PART_POP_MS = 450;
const PART_POP_FROM = 0.6;

/**
 * 部件出场效果：本幕每条部件出现指令，按组件声明的出场方式追加补间（draw 画出 / pop 弹出；fade 不追加）。
 * 只认部件声明，不认组件类型。
 */
function partEnterEntries(sceneId: string, entries: readonly TimelineEntry[], partSpecs: ReadonlyMap<string, readonly PartSpec[]>): TimelineEntry[] {
  const added: TimelineEntry[] = [];
  for (const entry of entries) {
    if (entry.kind !== "show" || entry.sceneId !== sceneId || !entry.nodeId.includes("#")) continue;
    const [host, name] = entry.nodeId.split("#", 2) as [string, string];
    const spec = partSpecs.get(host)?.find((s) => s.name === name);
    const base = { kind: "tween" as const, sceneId, beatId: entry.beatId, nodeId: entry.nodeId };
    if (spec?.enter === "draw") {
      added.push({ ...base, property: "draw", keyframes: [{ at: entry.at, value: 0 }, { at: entry.at + PART_DRAW_MS, value: 1, easing: "easeOut" }] });
    } else if (spec?.enter === "pop" && spec.origin) {
      added.push({
        ...base,
        property: "scale",
        pivot: spec.origin,
        keyframes: [{ at: entry.at, value: PART_POP_FROM }, { at: entry.at + PART_POP_MS, value: 1, easing: "backOut" }],
      });
    }
  }
  return added;
}

/** 聚光灯：未突出的部件压暗到的不透明度与过渡时长。 */
const SPOTLIGHT_DIM_OPACITY = 0.3;
const SPOTLIGHT_MS = 300;

/**
 * 聚光灯的亮暗变化：beat 声明 spotlight 时，被突出部件所在节点的其它已声明部件压暗、突出的保持原样；
 * 后续不再突出该节点的 beat 恢复。只在亮暗变化时补间（连续突出时不会先亮再暗地闪）。
 * state 跨 beat 保存每个部件当前的目标不透明度（缺省 1）。
 */
function spotlightEntries(
  sceneId: string,
  beat: Scene["beats"][number],
  at: number,
  partSpecs: ReadonlyMap<string, readonly PartSpec[]>,
  state: Map<string, number>
): TimelineEntry[] {
  const lit = new Set((beat.spotlight ?? []).map((ref) => `${sceneId}:${ref}`));
  const hosts = new Set([...lit].map((key) => key.split("#")[0]!));
  const targets = new Map<string, number>();
  for (const host of hosts) {
    for (const spec of partSpecs.get(host) ?? []) {
      const key = `${host}#${spec.name}`;
      targets.set(key, lit.has(key) ? 1 : SPOTLIGHT_DIM_OPACITY);
    }
  }
  for (const key of state.keys()) if (!targets.has(key)) targets.set(key, 1);
  const entries: TimelineEntry[] = [];
  for (const [key, target] of targets) {
    const current = state.get(key) ?? 1;
    if (current === target) continue;
    state.set(key, target);
    entries.push({
      kind: "tween",
      sceneId,
      beatId: beat.id,
      nodeId: key,
      property: "opacity",
      keyframes: [
        { at, value: current },
        { at: at + SPOTLIGHT_MS, value: target, easing: "easeOut" },
      ],
    });
  }
  return entries;
}

export function buildTimeline(
  scenes: Scene[],
  placements: Map<string, PlacedNode>,
  morphPlan?: Map<string, TermMorph[]>,
  displayByScene?: Map<string, SceneDisplay>,
  partSpecs: ReadonlyMap<string, readonly PartSpec[]> = new Map()
): FlatTimeline {
  const entries: TimelineEntry[] = [];
  const sceneSpans: Array<{ sceneId: string; start: number; end: number }> = [];
  const beatSpans: Array<{ sceneId: string; beatId: string; start: number; end: number }> = [];
  let t = 0;

  for (const scene of scenes) {
    const sceneStart = t;
    // 「节点何时出现、何时消失」由可见性状态表决定（只消费 layout 的中立信号）。
    const visibility = new SceneVisibility(displayByScene?.get(scene.id));
    const shown = new Set<string>();
    const sceneGroupId = `scene:${scene.id}`;
    const drawOn = displayByScene?.get(scene.id)?.drawOn ?? {};
    const overlays = new Set(displayByScene?.get(scene.id)?.overlays ?? []);
    const nonModalOverlays = new Set(displayByScene?.get(scene.id)?.nonModalOverlays ?? []);
    /** 聚光灯：部件当前的目标不透明度（跨 beat）。 */
    const spotlightState = new Map<string, number>();
    const drawIn = (beatId: string, nodeId: string, at: number) => {
      const length = drawOn[nodeId];
      if (length !== undefined) entries.push(drawInEntry(scene.id, beatId, nodeId, at, length));
    };
    // 场景开始：show 场景 group（换幕）。非首幕带淡入，与上一幕的淡出形成交叉过渡。
    entries.push({
      kind: "show",
      sceneId: scene.id,
      beatId: scene.beats[0]?.id ?? "",
      nodeId: sceneGroupId,
      at: t,
      duration: 0,
      ...(t > 0 ? { fade: SCENE_FADE_MS } : {}),
    });

    const hasDimmingOverlay = (beatId: string) =>
      scene.nodes.some((node) => overlays.has(node.id) && !nonModalOverlays.has(node.id) && nodeBelongsToBeat(node, beatId));
    /** 当前浮层段的开始时刻（段内为 undefined 以外的值）。 */
    let overlaySegmentStart: number | undefined;

    scene.beats.forEach((beat, beatIndex) => {
      const beatStart = t;
      /** 本分镜出现的临时节点（分镜结束时淡出）。 */
      const beatTransients: string[] = [];
      /** 本分镜开始前已出现的节点（强调只作用于它们）。 */
      const shownBefore = new Set(shown);
      /** 本分镜出现的浮层 → 出现时刻。 */
      const overlayShowAt = new Map<string, number>();

      // 节点在 beat 开始时首次出现：只出现「该 beat 对应的节点」（node.id = n-<beatId>），
      // 同位置替换：出现新节点时隐藏上一个 beat 的节点（实现「原地演变」而非堆叠）。
      for (const node of scene.nodes) {
        if (!nodeBelongsToBeat(node, beat.id)) continue;
        if (!shown.has(node.id)) {
          const plan = visibility.enter(node.id);
          if (plan.pinned) {
            entries.push({ kind: "show", sceneId: scene.id, beatId: beat.id, nodeId: `${scene.id}:${node.id}`, at: t, duration: 200 });
            drawIn(beat.id, node.id, t);
            shown.add(node.id);
            continue;
          }
          if (plan.transient) {
            // 段首的浮层等本分镜的新描边（如原文标注）画完再出现，视线先落到原文、再到浮层；
            // 段内后续的浮层在分镜开头出现，与上一个浮层的收起交叉淡化（底层已变淡，不必再等）。
            const isOverlay = overlays.has(node.id);
            const at = isOverlay && overlaySegmentStart === undefined ? t + DRAW_DELAY_MS + DRAW_MS : t;
            entries.push({ kind: "show", sceneId: scene.id, beatId: beat.id, nodeId: `${scene.id}:${node.id}`, at, duration: 200, fade: TRANSIENT_FADE_MS });
            drawIn(beat.id, node.id, at);
            if (isOverlay) overlayShowAt.set(node.id, at);
            shown.add(node.id);
            beatTransients.push(node.id);
            continue;
          }
          const { turnsPage } = plan;
          for (const exit of plan.exits) {
            const exitNodeId = `${scene.id}:${exit.nodeId}`;
            if (exit.kind === "hide") {
              // 翻页：上一页内容一起淡出；原地替换：旧节点渐隐（与 term 滑入交叉淡出）。
              entries.push({ kind: "hide", sceneId: scene.id, beatId: beat.id, nodeId: exitNodeId, at: t, fade: exit.reason === "page" ? PAGE_FADE_MS : MORPH_DURATION_MS });
            } else {
              // 推导板书：上一行保留但变淡，视线落到新行。
              entries.push({
                kind: "tween",
                sceneId: scene.id,
                beatId: beat.id,
                nodeId: exitNodeId,
                property: "opacity",
                keyframes: [
                  { at: t, value: 1 },
                  { at: t + HISTORY_DIM_MS, value: HISTORY_OPACITY, easing: "easeOut" },
                ],
              });
            }
          }
          const placed = placements.get(node.id);
          entries.push({
            kind: "show",
            sceneId: scene.id,
            beatId: beat.id,
            nodeId: `${scene.id}:${node.id}`,
            at: t,
            duration: placed ? Math.max(placed.height, 200) : 200,
          });
          drawIn(beat.id, node.id, t);
          shown.add(node.id);
          const morphs = morphPlan?.get(`${scene.id}:${node.id}`);
          if (morphs) {
            entries.push(...termEntries({ sceneId: scene.id, beatId: beat.id, nodeId: node.id, morphs, at: t, turnsPage, placedHeight: placed?.height }));
          }
        }
      }

      // 强调：此前已出现、有描边长度的节点在本分镜里依次重描一次（排在本分镜新描边画完之后）。
      // 没有描边长度的节点不强调。
      const drawsNew = scene.nodes.some((node) => nodeBelongsToBeat(node, beat.id) && drawOn[node.id] !== undefined);
      const emphasized = (beat.emphasis ?? []).filter((id) => shownBefore.has(id) && drawOn[id] !== undefined);
      const retrace = retraceEntries(scene.id, beat.id, emphasized, drawOn, t + DRAW_DELAY_MS + (drawsNew ? DRAW_MS : 0));
      entries.push(...retrace.entries);

      // 聚光灯：突出的部件保持、同节点其它部件压暗（只在亮暗变化时补间）。
      entries.push(...spotlightEntries(scene.id, beat, t, partSpecs, spotlightState));

      // 旁白分句的时间槽：子部件变化与字幕共用。
      const slots = sentenceSlots(beat, t);
      const parts = partChangeEntries(scene.id, beat, slots, overlayShowAt, t);
      entries.push(...parts.entries);
      entries.push(...narrationEntries(scene.id, beat.id, slots, beat.subtitle));
      const last = slots.at(-1)!;
      const narrationEnd = last.at + last.duration;

      const overlayEnd = Math.max(0, ...[...overlayShowAt.values()].map((at) => at + TRANSIENT_FADE_MS));
      t += Math.max(MIN_SENTENCE_DURATION_MS, narrationEnd - t, (retrace.end ?? t) - t, parts.end - t, overlayEnd - t);
      for (const id of beatTransients) {
        entries.push({ kind: "hide", sceneId: scene.id, beatId: beat.id, nodeId: `${scene.id}:${id}`, at: t, fade: TRANSIENT_FADE_MS });
      }
      beatSpans.push({ sceneId: scene.id, beatId: beat.id, start: beatStart, end: t });

      // 浮层段：连续带浮层的分镜算一段，底层内容在段首随第一个浮层变淡、段尾恢复，段内不反复明暗。
      const dimmingShows = [...overlayShowAt.entries()].filter(([id]) => !nonModalOverlays.has(id));
      if (overlaySegmentStart === undefined && dimmingShows.length > 0) overlaySegmentStart = Math.min(...dimmingShows.map(([, at]) => at));
      const next = scene.beats[beatIndex + 1];
      if (overlaySegmentStart !== undefined && !(next && hasDimmingOverlay(next.id))) {
        const dimmed = overlaySegmentStart + UNDERLAY_FADE_MS;
        const end = Math.max(t, dimmed);
        entries.push({
          kind: "tween",
          sceneId: scene.id,
          beatId: beat.id,
          nodeId: underlayNodeId(scene.id),
          property: "opacity",
          keyframes: [
            { at: overlaySegmentStart, value: 1 },
            { at: dimmed, value: UNDERLAY_OPACITY, easing: "easeOut" },
            { at: end, value: UNDERLAY_OPACITY },
            { at: end + UNDERLAY_FADE_MS, value: 1, easing: "easeOut" },
          ],
        });
        overlaySegmentStart = undefined;
      }
    });

    // 没有显式部件变化的图元：按结构补出场补间（不改变可见性，内部部件仍继承节点根）。
    entries.push(...autoPartTweens(scene.id, entries, partSpecs, t));
    // 依赖补齐：如「关系」在两端「概念」都出现后再出现（组件声明的依赖，与组件类型无关）。
    entries.push(...dependentPartEntries(scene.id, entries, partSpecs, t));
    // 部件出场效果（按组件声明：画出 / 弹出）。
    entries.push(...partEnterEntries(scene.id, entries, partSpecs));

    // 幕级声明动作（补间轨道 / AnimationPlan）；显式动作可能晚于旁白，场景时长取两者最大值。
    const actions = sceneActionEntries(scene, sceneStart);
    entries.push(...actions.entries);
    if (actions.end > t) t = actions.end;

    // 场景结束：hide 场景 group（换幕，淡出，与下一幕淡入交叉）。
    entries.push({ kind: "hide", sceneId: scene.id, beatId: scene.beats.at(-1)?.id ?? "", nodeId: sceneGroupId, at: t, fade: SCENE_FADE_MS });
    sceneSpans.push({ sceneId: scene.id, start: sceneStart, end: t });
  }

  return { entries, duration: t, sceneSpans, beatSpans };
}
