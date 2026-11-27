import type { ContentModel, DirectionPlan, SceneRepresentation } from "@aniany/contracts";
import { recomputeRun } from "./live-run";
import { readRunMeta } from "./run-history";

export interface Review {
  score: number;
  anchor: string;
  focus: string;
  reference: string;
  narrationRepeat: boolean;
  detailsOnlyInSubtitles: string[];
  issues: string[];
  suggestions: string[];
}

function strings(value: unknown): string[] {
  return Array.isArray(value) ? value.filter((item): item is string => typeof item === "string") : [];
}

export const ReviewSchema = {
  parse(input: unknown): Review {
    const value = (input ?? {}) as Record<string, unknown>;
    if (typeof value.score !== "number" || !Number.isFinite(value.score)) throw new Error("缺少 score");
    return {
      score: Math.max(1, Math.min(5, Math.round(value.score))),
      anchor: typeof value.anchor === "string" ? value.anchor : "",
      focus: typeof value.focus === "string" ? value.focus : "",
      reference: typeof value.reference === "string" ? value.reference : "",
      narrationRepeat: value.narrationRepeat === true,
      detailsOnlyInSubtitles: strings(value.detailsOnlyInSubtitles),
      issues: strings(value.issues),
      suggestions: strings(value.suggestions),
    };
  },
};

export const REVIEW_RUBRIC = `按以下维度检查：
1. 是否有稳定的锚点（题板 / 物体 / 图 / 当前状态），以及本帧清楚的焦点。
2. 参考层（完整流程图 / 知识图 / 目录）是否抢了主画面。
3. 画面是否只是复读字幕，没有提供额外结构或关系。
4. 当前步骤 / 进度 / 当前对象是否明确。
5. 是否有遮挡、越界、字号过小、信息挤在一起。
给出 1–5 分（5 最好），并列出具体问题和修改建议。
只输出 JSON，字段：score, anchor, focus, reference, narrationRepeat, detailsOnlyInSubtitles, issues, suggestions。`;

export const VISION_PROMPT = `你是教学动画的视觉评审，只根据这一帧画面评分。\n${REVIEW_RUBRIC}`;
export const LAYOUT_PROMPT = `你是教学动画的布局评审。你拿到的是 composition 的结构描述，不是截图；只能根据节点类型、区域、文本、旁白和变化判断。
- block / board 上的节点在同幕内常驻；
- region=overlay 的节点是逐拍浮层，只在该节点的 beat 出现，不要当成同屏叠加；
- 节点的 parts 是组件内部可寻址部件，spotlight / shown / hidden 指向这些部件，不是缺节点；
- shown / hidden 是本拍发生的显隐变化；visible 是本拍结束时的累计可见内容，写成「节点」或「节点#部件」；没有变化的部件不会重复列出。\n${REVIEW_RUBRIC}`;

function clip(text: string | undefined, length = 100): string {
  return (text ?? "").replace(/\s+/g, " ").slice(0, length);
}

function clip300(text: string | undefined): string {
  return clip(text, 300);
}

function labelsOf(value: unknown, keys: readonly string[]): string[] {
  return Array.isArray(value)
    ? value.flatMap((item) => {
        if (!item || typeof item !== "object") return [];
        const record = item as Record<string, unknown>;
        const text = keys.map((key) => record[key]).find((field): field is string => typeof field === "string" && field.length > 0);
        return text ? [text] : [];
      })
    : [];
}

function nodeText(props: Record<string, unknown>): string | undefined {
  if (typeof props.text === "string") return clip300(props.text);
  if (typeof props.title === "string" && typeof props.detail === "string") return clip300(`${props.title}｜${props.detail}`);
  if (typeof props.title === "string") return clip300(props.title);
  if (Array.isArray(props.blocks)) {
    const blocks = props.blocks.flatMap((block) => (block && typeof block === "object" && typeof (block as { text?: unknown }).text === "string" ? [(block as { text: string }).text] : []));
    if (blocks.length > 0) return clip300(blocks.join(" / "));
  }
  if (typeof props.meaning === "string") return clip300(`标注：${props.meaning}${typeof props.shape === "string" ? ` / ${props.shape}` : ""}`);
  if (Array.isArray(props.entities) && Array.isArray(props.columns)) {
    const labelOf = new Map(
      props.entities.flatMap((entity) =>
        entity && typeof entity === "object" && typeof (entity as { id?: unknown }).id === "string" && typeof (entity as { label?: unknown }).label === "string"
          ? [[(entity as { id: string }).id, (entity as { label: string }).label] as const]
          : []
      )
    );
    const columns = props.columns.flatMap((column) => {
      if (!column || typeof column !== "object") return [];
      const item = column as { title?: unknown; entities?: unknown };
      const title = typeof item.title === "string" ? item.title : "";
      const entities = Array.isArray(item.entities)
        ? item.entities.filter((id): id is string => typeof id === "string").map((id) => labelOf.get(id) ?? id)
        : [];
      return title ? [`${title}[${entities.join("、")}]`] : entities;
    });
    const tags = labelsOf(props.tags, ["text"]).map((text) => `标签：${text}`);
    const relations = labelsOf(props.relations, ["label"]);
    const progress = typeof props.progress === "string" ? `进度 ${props.progress}；` : "";
    return clip300(`${progress}列：${columns.join(" / ")}${tags.length > 0 ? `；${tags.join("；")}` : ""}${relations.length > 0 ? `；关系：${relations.join("、")}` : ""}`);
  }
  if (Array.isArray(props.events)) {
    return clip300(
      props.events
        .flatMap((event, index) => {
          if (!event || typeof event !== "object") return [];
          const item = event as { title?: unknown; detail?: unknown; marker?: unknown };
          const title = typeof item.title === "string" ? item.title : "";
          const detail = typeof item.detail === "string" ? `：${item.detail}` : "";
          const marker = typeof item.marker === "string" ? `[${item.marker}] ` : "";
          return title ? [`${index + 1}/${(props.events as unknown[]).length} ${marker}${title}${detail}`] : [];
        })
        .join(" / ")
    );
  }
  if (Array.isArray(props.columns)) {
    const titles = props.columns.flatMap((column) => (column && typeof column === "object" && typeof (column as { title?: unknown }).title === "string" ? [(column as { title: string }).title] : []));
    const dimensions = Array.isArray(props.dimensions) ? props.dimensions.filter((item): item is string => typeof item === "string") : [];
    const values = Array.isArray(props.values) ? props.values : [];
    if (dimensions.length > 0 && values.length > 0) {
      return clip300(`对比矩阵：${titles.length} 列（${titles.join("、")}）× ${dimensions.length} 行（${dimensions.join("、")}）；空单元格表示缺少事实。`);
    }
    return clip300(
      props.columns
        .flatMap((column, index) => {
          if (!column || typeof column !== "object") return [];
          const item = column as { title?: unknown; points?: unknown };
          const title = typeof item.title === "string" ? item.title : "";
          const points = Array.isArray(item.points) ? item.points.filter((point): point is string => typeof point === "string") : [];
          const progress = `${index + 1} / ${(props.columns as unknown[]).length}`;
          return title ? [`${progress} ${title}：${points.join("；")}`] : [];
        })
        .join(" / ")
    );
  }
  if (Array.isArray(props.concepts)) {
    const labels = props.concepts.flatMap((concept) => (concept && typeof concept === "object" && "label" in concept ? [String((concept as { label: unknown }).label)] : []));
    const relations = Array.isArray(props.relations) ? props.relations.length : 0;
    return clip300(`${typeof props.title === "string" ? `${props.title}｜` : ""}${labels.length} 个概念 / ${relations} 条关系：${labels.join("、")}`);
  }
  return undefined;
}

export interface LayoutDescription {
  runId: string;
  question: string;
  kind: string;
  layout: string | undefined;
  scenes: Array<{
    id: string;
    template: string;
    nodes: Array<{ id: string; type: string; region: string; beat?: string; text?: string; attach?: string; parts?: string[] }>;
    beats: Array<{
      id: string;
      narration: string;
      partChanges: number;
      spotlight: number;
      lit: string[];
      shown: string[];
      hidden: string[];
      visible: string[];
      interactions: number;
    }>;
  }>;
  notes: string[];
}

/** 只读：把运行整理成 LLM 可审的布局描述，不读像素。 */
export async function describeRun(runId: string, baseDir: string): Promise<LayoutDescription> {
  const { manifest, store } = await recomputeRun(runId, baseDir);
  const read = async <T>(stageId: string): Promise<T | undefined> => {
    const ref = manifest.outputs[stageId];
    return ref ? ((await store.read(ref)).payload as T) : undefined;
  };
  const content = await read<ContentModel>("content-model");
  const direction = await read<DirectionPlan>("direction");
  const representation = await read<SceneRepresentation>("composition");
  if (!content || !direction || !representation) throw new Error(`${runId}：缺少 content-model / direction / composition`);
  const byBeat = new Map(direction.scenes.flatMap((scene) => scene.beats.map((beat) => [beat.id, beat] as const)));
  return {
    runId,
    question: readRunMeta(runId, baseDir)?.question ?? "",
    kind: content.kind,
    layout: content.layout,
    scenes: representation.document.scenes.map((scene) => {
      const partsByHost = new Map<string, Set<string>>();
      const note = (ref: string) => {
        const [host, part] = ref.split("#");
        if (!host || !part) return;
        const parts = partsByHost.get(host) ?? new Set<string>();
        parts.add(part);
        partsByHost.set(host, parts);
      };
      for (const beat of scene.beats) {
        for (const ref of beat.spotlight ?? []) note(ref);
        for (const change of beat.partChanges ?? []) note(change.part);
      }
      const knownParts = [...partsByHost].flatMap(([host, parts]) => [...parts].map((part) => `${host}#${part}`));
      const overlayHosts = new Set(scene.nodes.filter((node) => node.layoutIntent?.region === "overlay").map((node) => node.id));
      const nodeBeat = new Map(scene.nodes.map((node) => [node.id, node.beatId] as const));
      const partHosts = new Set(partsByHost.keys());
      const visibleState = new Map<string, boolean>();
      return {
        id: scene.id,
        template: String((scene.layout as { template?: unknown }).template ?? "center"),
        nodes: scene.nodes.slice(0, 30).map((node) => {
          const text = nodeText(node.props as Record<string, unknown>);
          const parts = [...(partsByHost.get(node.id) ?? [])].slice(0, 30);
          const attach = (node.layoutIntent as { attach?: { node?: string; part?: string } | string } | undefined)?.attach;
          return {
            id: node.id,
            type: node.componentType,
            region: node.layoutIntent?.region ?? "content",
            ...(node.beatId ? { beat: node.beatId } : {}),
            ...(text ? { text } : {}),
            ...(attach ? { attach: typeof attach === "string" ? attach : `${attach.node ?? ""}#${attach.part ?? ""}` } : {}),
            ...(parts.length > 0 ? { parts } : {}),
          };
        }),
        beats: scene.beats.map((beat) => {
          // 同一拍里先 hide 后 show 是正常写法，按最终状态描述，避免看起来“同时显示又隐藏”。
          const state = new Map<string, "show" | "hide">();
          for (const change of beat.partChanges ?? []) {
            const part = change.part.split("#")[1] ?? change.part;
            state.set(part, change.action);
            visibleState.set(change.part, change.action === "show");
          }
          return {
            id: beat.id,
            narration: clip(byBeat.get(beat.id)?.narration.text, 240),
            partChanges: beat.partChanges?.length ?? 0,
            spotlight: beat.spotlight?.length ?? 0,
            lit: (beat.spotlight ?? []).map((ref) => ref.split("#")[1] ?? ref),
            shown: [...state].filter(([, action]) => action === "show").map(([part]) => part).slice(0, 30),
            hidden: [...state].filter(([, action]) => action === "hide").map(([part]) => part).slice(0, 30),
            visible: [
              ...knownParts.filter((ref) => {
                const host = ref.split("#")[0]!;
                if (overlayHosts.has(host) && nodeBeat.get(host) !== beat.id) return false;
                return visibleState.get(ref) !== false;
              }),
              // 没有 parts 的节点靠节点显隐表达，补进 visible，避免被误判成不可见。
              ...scene.nodes
                .filter((node) => {
                  if (partHosts.has(node.id)) return false;
                  if (!node.beatId || node.beatId === beat.id) return true;
                  const region = node.layoutIntent?.region;
                  return region === "board" || region === "aside" || region === "title";
                })
                .map((node) => node.id),
            ].slice(0, 40),
            interactions: byBeat.get(beat.id)?.interactionIntents.length ?? 0,
          };
        }),
      };
    }),
    notes: representation.compositionReport.selectionNotes ?? [],
  };
}
