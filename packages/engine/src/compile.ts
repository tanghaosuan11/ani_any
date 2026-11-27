import type {
  CompiledArtifact,
  CompileSettings,
  SceneDocument,
  Diagnostic,
  PlayableDocument,
  PlayableDocumentV3,
  TermBox,
} from "@aniany/contracts";
import { playableFeatures } from "@aniany/contracts";
import { sha256Hex } from "./hash";
import { CONTENT_RATIO, TEXT_TOKEN_SIZE, canvasScale, measureText } from "@aniany/core";
import { selectMeasurer, readText, type Measurer } from "./measure";
import { DEFAULT_CANVAS_HEIGHT, DEFAULT_CANVAS_WIDTH, layoutScene, type PlacedNode } from "./layout";
import { computeCamera } from "./camera";
import { expandScene } from "./expand";
import { buildTimeline, type SceneDisplay } from "./timeline";
import { contentOverlapDiagnostics } from "./timeline-rules";
import { nodeBelongsToBeat } from "./beat";
import { resolveTermLayouts, resolveTermMorphs } from "./term-layout";
import { validateDocument } from "./validate";
import { designRuleDiagnostics } from "./design-audit";
import { checkComponentCapabilities } from "./capabilities";
import { attachChoiceStateLayers, compileChoiceInteractions, revealEnvelope } from "./interaction-compile";
import { compileFillInteractions } from "./fill-compile";
import { compileTextInteractions } from "./text-compile";
import { compileAssignmentInteractions } from "./assignment-compile";
import { compileSliders } from "./slider-compile";
import { mathjaxTypesetter, type Typesetter } from "./typeset";
import { buildUiTimeline, expandUiLayer, layoutUiLayer } from "./ui-layer";
import { applyTextRoles } from "./text-roles";

/** 编译实现版本：编译行为变化时递增，进入 buildFingerprint。 */
const COMPILE_IMPLEMENTATION_VERSION = "compile/1";

/**
 * 确定性编译。
 *
 * prepare → measure → layout → expand → timeline → validate → package。
 * 只读 document，不读 bindings、ContentModel / DirectionPlan。
 * 组件在 expand 阶段展开成内核（shape-kernel），playable 为 playable/2。
 */
export function compileDocument(
  input: SceneDocument,
  settings: CompileSettings,
  measurer?: Measurer,
  typeset: Typesetter = mathjaxTypesetter
): CompiledArtifact {
  const document = applyTextRoles(input);
  // 公式（equation）用 typeset 的真实 SVG 尺寸（与 typeset 的固定 px 缩放一致），
  // 不做字符数估算，保证 layout 居中与跨公式 morph 起点精确。
  const baseMeasurer = measurer ?? selectMeasurer(settings.measurerProfile);
  const recipeByType = new Map(settings.components.components.map((c) => [c.type, c]));
  const m: Measurer = {
    profile: baseMeasurer.profile,
    measure(node, options) {
      // 组件自带测量优先（公式由 recipe 用排版能力测；示意图自带画布尺寸）；
      // compile 不硬编码组件类型。
      const recipe = recipeByType.get(node.componentType);
      const componentSize = recipe?.measure?.(node.props, {
        typesetMath: (latex) => typeset.typeset(latex),
        ...(options?.maxWidth !== undefined ? { maxWidth: options.maxWidth } : {}),
        ...(options?.targets ? { targets: options.targets } : {}),
        ...(options?.box ? { box: options.box } : {}),
      });
      if (componentSize) return componentSize;
      // 内联字号或样式 token（标题等）：按真实字号测量，保证布局留白与居中准确。
      const props = node.props as Record<string, unknown>;
      const tokenSize = typeof props.styleToken === "string" ? TEXT_TOKEN_SIZE[props.styleToken] : undefined;
      const fontSize = typeof props.fontSize === "number" ? props.fontSize : tokenSize;
      if (typeof fontSize === "number" && fontSize > 0) {
        const metrics = measureText(readText(node) ?? "", { fontSize });
        return { width: Math.ceil(metrics.width) + 24, height: metrics.height + 8 };
      }
      return baseMeasurer.measure(node);
    },
  };
  // 未显式给 limits 时，画布默认跟随 viewport（播放器/1080p 场景），
  // 否则会自动落到 800×600，长文本/大图在 center 模板里越界。
  const canvasWidth =
    typeof settings.limits.canvasWidth === "number"
      ? settings.limits.canvasWidth
      : (settings.viewport?.width ?? DEFAULT_CANVAS_WIDTH);
  const canvasHeight =
    typeof settings.limits.canvasHeight === "number"
      ? settings.limits.canvasHeight
      : (settings.viewport?.height ?? DEFAULT_CANVAS_HEIGHT);
  const viewport = settings.viewport ?? { width: canvasWidth, height: canvasHeight };

  // measure + layout（场景内；flow/grid 会按内容与宽度预算自动推导画布）。
  const scenesWithLayout = document.scenes.map((scene) => ({
    scene,
    layout: layoutScene(scene, m, { canvasWidth, canvasHeight, viewport, safeArea: true, ...(settings.contentRatio !== undefined ? { contentRatio: settings.contentRatio } : {}) }),
  }));

  const placements = new Map<string, PlacedNode>();
  const displayByScene = new Map<string, SceneDisplay>();
  const layoutIssues: Diagnostic[] = [];
  for (const { scene, layout } of scenesWithLayout) {
    layoutIssues.push(...layout.diagnostics);
    displayByScene.set(scene.id, {
      accumulate: layout.accumulate,
      pinned: layout.pinned,
      transient: layout.transient,
      dimHistory: layout.dimHistory,
      pageStarts: layout.pageStarts,
      drawOn: layout.drawOn,
      overlays: layout.overlays,
      nonModalOverlays: layout.nonModalOverlays,
    });
    for (const placed of layout.nodes) {
      placements.set(placed.id, placed);
    }
  }

  const validation = validateDocument(document, settings.components);
  const capabilityIssues = checkComponentCapabilities(settings.components);
  const issues: Diagnostic[] = [
    ...validation.issues,
    ...layoutIssues,
    ...capabilityIssues,
    ...designRuleDiagnostics(document, settings.components),
  ];

  // 先 expand（产出 term 元数据 sidecar），再编排 timeline。
  // timeline 只消费编译产物（assetTerms / placements），不直接调排版能力，避免阶段耦合。
  const assetTerms = new Map<string, TermBox[]>();
  const wrapWidths = new Map(scenesWithLayout.map(({ scene, layout }) => [scene.id, layout.wrapWidth]));
  const nodeWrapWidths = new Map(
    scenesWithLayout.flatMap(({ scene, layout }) => Object.entries(layout.nodeWrapWidths).map(([nodeId, width]) => [`${scene.id}:${nodeId}`, width] as const))
  );
  const nodeTargets = new Map(
    scenesWithLayout.flatMap(({ scene, layout }) => Object.entries(layout.nodeTargets).map(([nodeId, rects]) => [`${scene.id}:${nodeId}`, rects] as const))
  );
  const overlays = new Map(scenesWithLayout.map(({ scene, layout }) => [scene.id, layout.overlays]));
  const sceneRoot = expandScene({ document, recipes: settings.components.components, placements, typeset, assetTerms, wrapWidths, nodeWrapWidths, nodeTargets, overlays });
  // 合成 term 位置（layout placement + 排版 bbox）后交给 timeline，位置只有一个来源。
  const termLayouts = resolveTermLayouts(document.scenes, placements, assetTerms);
  // term 锚点匹配 + 位移集中到 compile，timeline 只消费 morph 计划。
  const morphPlan = resolveTermMorphs(document.scenes, termLayouts);
  // 组件声明的部件（「幕:节点」→ 部件声明）：timeline 据此补齐依赖部件的出现时刻、执行聚光灯压暗。
  const partSpecs = new Map(
    document.scenes.flatMap((s) =>
      s.nodes.flatMap((node) => {
        const specs = recipeByType.get(node.componentType)?.parts?.(node.props) ?? [];
        return specs.length > 0 ? [[`${s.id}:${node.id}`, specs] as const] : [];
      })
    )
  );
  const timeline = buildTimeline(document.scenes, placements, morphPlan, displayByScene, partSpecs);
  const choices = compileChoiceInteractions({
    document,
    measure: m,
    placements,
    wrapWidths,
    nodeWrapWidths,
    timeline,
    overlays: new Map(scenesWithLayout.map(({ scene, layout }) => [scene.id, layout.overlays])),
  });
  issues.push(...choices.diagnostics);
  const scene = { root: attachChoiceStateLayers(sceneRoot, choices.layers) };
  const sliders = compileSliders({
    document,
    recipes: settings.components.components,
    placements,
    typeset,
    wrapWidths,
    nodeWrapWidths,
  });
  issues.push(...sliders.diagnostics);
  const fills = compileFillInteractions({ document, timeline });
  issues.push(...fills.diagnostics);
  const texts = compileTextInteractions({ document, timeline });
  issues.push(...texts.diagnostics);
  const matches = compileAssignmentInteractions({ document, timeline });
  issues.push(...matches.diagnostics);

  // 时间维度的版式规则：同时可见的内容块不能互相压住（分镜替换不算重叠）。
  issues.push(
    ...contentOverlapDiagnostics(
      document.scenes,
      new Map(scenesWithLayout.map(({ scene, layout }) => [scene.id, layout.nodes])),
      timeline.entries,
      new Map(timeline.sceneSpans.map((span) => [span.sceneId, span.end]))
    )
  );

  // 相机（正交）：center 幕整画布静态取景；flow/grid 幕按 beat 取景（不放大、必要时缩小、clamp 在画布内）。
  const beatSpanByKey = new Map(timeline.beatSpans.map((b) => [`${b.sceneId}:${b.beatId}`, b]));
  const camera = computeCamera({
    scenes: scenesWithLayout.map(({ scene, layout }, i) => {
      const span = timeline.sceneSpans[i];
      const placedById = new Map(layout.nodes.map((n) => [n.id, n]));
      return {
        canvas: layout.canvas,
        start: span?.start ?? 0,
        end: span?.end ?? timeline.duration,
        // 中立信号：布局是否累积显示；是否需要逐步取景由相机按画布与视口判断。
        spread: layout.accumulate,
        beats: scene.beats.map((beat) => {
          const bs = beatSpanByKey.get(`${scene.id}:${beat.id}`);
          const beatNode = scene.nodes.find((n) => nodeBelongsToBeat(n, beat.id));
          const placed = beatNode ? placedById.get(beatNode.id) : undefined;
          return {
            at: bs?.start ?? span?.start ?? 0,
            focus: placed ? { x: placed.x, y: placed.y, width: placed.width, height: placed.height } : undefined,
          };
        }),
      };
    }),
    viewport,
  });

  // 屏幕空间元素（字幕）的缩放与内容放大同一规则：视口相对基准画布，只放大不缩小。
  const uiScale = Math.max(1, canvasScale(viewport));
  // 界面层（屏幕空间）：独立布局 / 展开 / 定时，不进相机取景；时间按幕时间轴的 beat 区间。
  const uiNodes = document.ui?.nodes ?? [];
  const ui = document.ui && uiNodes.length > 0
    ? (() => {
        // 浮层卡片是讲解内容（与幕内同一讲解内容比例）；角落入口是屏幕控件（按屏幕比例）。
        const uiLayout = layoutUiLayer(uiNodes, m, viewport, uiScale, Math.max(1, canvasScale(viewport) * (settings.contentRatio ?? CONTENT_RATIO)));
        return {
          root: expandUiLayer(uiNodes, settings.components.components, uiLayout, typeset),
          ...buildUiTimeline(document.ui, uiLayout, timeline.beatSpans),
        };
      })()
    : undefined;
  const baseDoc: Omit<PlayableDocument, "requires"> = {
    schemaVersion: "playable/2",
    documentId: document.id,
    theme: document.theme,
    scene,
    timeline: ui ? [...timeline.entries, ...ui.entries] : timeline.entries,
    duration: ui ? Math.max(timeline.duration, ui.end) : timeline.duration,
    viewport,
    ...(camera ? { camera } : {}),
    ...(uiScale !== 1 ? { uiScale } : {}),
    ...(ui ? { ui: { root: ui.root } } : {}),
    ...(ui && ui.interactions.length > 0 ? { interactions: ui.interactions } : {}),
  };
  // 有 choice 才升 playable/3：reveal 一并转成信封，同一份文档只有一种交互表示。
  const { schemaVersion: _version, interactions: revealInteractions, ...shared } = baseDoc;
  const useV3 =
    choices.interactions.length > 0 ||
    sliders.interactions.length > 0 ||
    fills.interactions.length > 0 ||
    texts.interactions.length > 0 ||
    matches.interactions.length > 0;
  const playableDoc: PlayableDocument | PlayableDocumentV3 = useV3
    ? (() => {
        const v3 = {
          ...shared,
          schemaVersion: "playable/3" as const,
          interactions: [
            ...(revealInteractions ?? []).map(revealEnvelope),
            ...choices.interactions,
            ...sliders.interactions,
            ...fills.interactions,
            ...texts.interactions,
            ...matches.interactions,
          ],
          ...(Object.keys(sliders.parametric).length > 0 ? { parametric: sliders.parametric } : {}),
        };
        return { ...v3, requires: playableFeatures(v3) };
      })()
    : { ...baseDoc, requires: playableFeatures(baseDoc) };
  const ok = !issues.some((i) => i.severity === "error");
  const playable = JSON.stringify(playableDoc);

  const documentHash = sha256Hex(JSON.stringify(document));
  const buildFingerprint = sha256Hex(
    JSON.stringify({
      compiler: COMPILE_IMPLEMENTATION_VERSION,
      schemaVersion: "compiled-artifact/3",
      documentId: document.id,
      documentHash,
      themePreset: settings.themePreset,
      measurerProfile: settings.measurerProfile,
      layoutEngine: settings.layoutEngine,
      components: {
        id: settings.components.id,
        targetProfile: settings.components.targetProfile,
        contentHash: settings.components.contentHash,
      },
      limits: settings.limits,
      viewport: settings.viewport ?? null,
      contentRatio: settings.contentRatio ?? null,
    })
  );

  return {
    schemaVersion: "compiled-artifact/3",
    artifactId: `artifact-${sha256Hex(playable).slice(0, 12)}`,
    documentRevision: document.id,
    buildFingerprint,
    artifactHash: sha256Hex(playable),
    playable,
    ok,
    issues,
  };
}
