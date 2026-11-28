import katex from "katex";
import { matrixString } from "@aniany/core";
import {
  choicePayload,
  dragPayload,
  fillPayload,
  matchPayload,
  sliderPayload,
  textPayload,
  type HitArea,
  type KernelNode,
  type Paint,
  type Shape,
  type SliderInteractionPayload,
} from "@aniany/contracts";
import {
  SUBTITLE_LAYOUT,
  buildFrame,
  hitTest,
  narrationFontFit,
  resolveNarrationStyle,
  resolvePaint,
  resolveTextStyle,
  themeColors,
  type NodeFrame,
  type PlaybackEngine,
  type ShadowValue,
  type ThemeColors,
} from "@aniany/runtime";
import { sampleBakedPath } from "./parametric";
import { defaultTheme, themeForId, type Theme } from "./theme";

/**
 * Web 渲染器（只依赖 runtime playable，不 import layout / 创作阶段）。
 *
 * 只认内核（shape-kernel）：递归渲染 leaf/group/transform，不认 componentType。
 * Web 后端用 DOM + 内嵌 SVG（path/rect/ellipse），即「SVG 当汇编」的 Web 薄适配。
 * paint 的 token 由 theme 解析成颜色，不写死色值。
 *
 * 补帧：runtime 的 buildFrame 给出每帧计划（相机矩阵、各动画目标的最终矩阵、节点不透明度 / 画出 / 虚线 / 变形 / 高亮），
 * 这里只把它写进 DOM；时间轴采样与矩阵合成不在渲染端。
 */

/** 把 clip 形状转成 CSS `path()` 可用的 d（text/image 不支持）。 */
function shapeToPath(shape: Shape): string | undefined {
  if (shape.kind === "path") return shape.d;
  if (shape.kind === "rect") {
    const { width: w, height: h } = shape.size;
    return `M0 0 H${w} V${h} H0 Z`;
  }
  if (shape.kind === "ellipse") {
    const rx = shape.size.width / 2;
    const ry = shape.size.height / 2;
    return `M0 ${ry} A${rx} ${ry} 0 1 0 ${rx * 2} ${ry} A${rx} ${ry} 0 1 0 0 ${ry} Z`;
  }
  return undefined;
}

/** 阴影 → CSS 写法（`x y blur color`，0 不带单位），box-shadow / drop-shadow / text-shadow 通用。 */
function shadowCss(shadow: ShadowValue): string {
  const px = (v: number): string => (v === 0 ? "0" : `${v}px`);
  return `${px(shadow.x)} ${px(shadow.y)} ${px(shadow.blur)} ${shadow.color}`;
}

export interface WebRendererOptions {
  /** 界面交互切换后的回调（宿主据此决定是否暂停等；渲染器本身不控制播放）。 */
  onInteraction?(id: string, revealed: boolean): void;
  /** 选择题提交后的回调（宿主可据此记录 / 继续播放）。 */
  onChoice?(interactionId: string, selected: string[], correct: boolean): void;
  /** 填空题提交后的回调。 */
  onFill?(interactionId: string, value: string, correct: boolean): void;
  /** 多空填空题提交后的回调。 */
  onFillBlanks?(interactionId: string, values: Record<string, string>, correct: boolean): void;
  /** 自由文字提交后的回调。 */
  onText?(interactionId: string, value: string): void;
  /** 配对题提交后的回调。 */
  onMatch?(interactionId: string, assignments: Record<string, string>, correct: boolean): void;
  /** 拖拽题提交后的回调。 */
  onDrag?(interactionId: string, assignments: Record<string, string>, correct: boolean): void;
}

/**
 * 描边画出（draw 0..1）：描边路径按归一化长度（pathLength=1）逐步画出；只有填充的路径在最后四分之一淡入。
 * 画完后恢复路径原有的虚线样式。
 */
function applyDraw(el: HTMLElement, progress: number): void {
  el.querySelectorAll("path").forEach((p) => {
    if (p.dataset.fillOnly) {
      p.style.opacity = String(Math.max(0, Math.min(1, (progress - 0.75) / 0.25)));
      return;
    }
    if (progress >= 1) {
      if (p.dataset.dash !== undefined) {
        if (p.dataset.dash) p.setAttribute("stroke-dasharray", p.dataset.dash);
        else p.removeAttribute("stroke-dasharray");
        p.removeAttribute("pathLength");
        p.removeAttribute("stroke-dashoffset");
        delete p.dataset.dash;
      }
      return;
    }
    if (p.dataset.dash === undefined) p.dataset.dash = p.getAttribute("stroke-dasharray") ?? "";
    p.setAttribute("pathLength", "1");
    p.setAttribute("stroke-dasharray", "1 1");
    p.setAttribute("stroke-dashoffset", String(1 - progress));
  });
}

/** 渐变 id 序号（同一页面多个渲染器之间也不重复）。 */
let gradientSeq = 0;

export class WebRenderer {
  private elements = new Map<string, HTMLElement>();
  /** 节点 id → 形状种类（用于区分公式 term image / 示意图 path / 普通节点的高亮方式）。 */
  private leafKinds = new Map<string, Shape["kind"] | "group">();
  /** 元素自身底色（矩形 / 椭圆的填充或渐变）：清除底色高亮时恢复。 */
  private baseBackgrounds = new Map<string, string>();
  /** 可动画目标：id → 承载矩阵的元素（transform 包装优先于节点自身，与 runtime 的 animationTargets 同一规则）。 */
  private animTargets = new Map<string, HTMLElement>();
  private narrationEl: HTMLElement | null = null;
  /** 底部渐变遮罩（主题提供 scrim 时使用；只在有字幕时显示）。 */
  private narrationScrimEl: HTMLElement | null = null;
  /** 字幕文字块（无 scrim 时可退回整块底板）。 */
  private narrationTextEl: HTMLElement | null = null;
  /** 场景包装层：相机矩阵作用在它上面；字幕/HUD 在外层，不受相机影响。 */
  private sceneEl: HTMLElement | null = null;
  /** 界面层：屏幕空间（按钮、浮层），不受相机影响。 */
  private uiEl: HTMLElement | null = null;
  // 板书课件 96% 的帧是静止的（时间轴实测每帧只变 ~5 个对象），逐帧全量重写样式是移动端掉帧的主因。
  private applied = new Map<string, NodeFrame | undefined>();
  private transforms = new Map<string, string>();
  private cameraTransform = "";
  private pointerTargets = new Map<string, boolean>();
  private choiceFeedbackEl: HTMLElement | undefined;
  private choiceStatusEl: HTMLElement | undefined;
  private choiceActionsEl: HTMLElement | undefined;
  private sliderEl: HTMLElement | undefined;
  private appliedParametric = new Map<string, string>();
  private sliderDrag: SliderInteractionPayload | undefined;
  private sliderDown: ((event: PointerEvent) => void) | undefined;
  private sliderMove: ((event: PointerEvent) => void) | undefined;
  private sliderUp: (() => void) | undefined;
  private pausedHidden = new Set<string>();
  private pausedUndim = new Set<string>();
  private matchSelected: { interactionId: string; itemId: string } | undefined;
  private dragItem: { interactionId: string; itemId: string } | undefined;
  private narrationText: string | undefined;
  /** 字幕基准字号（主题 × uiScale）；每句按可用宽度缩到单行。 */
  private narrationFontSize: number | undefined;
  /** mount 后首帧要把 `register()` 的兜底 opacity=0 清掉（只做一次，之后靠差量）。 */
  private primed = false;
  /** 容器上的点击监听（按命中区域判定交互）；重新挂载时先移除。 */
  private clickHandler: ((event: MouseEvent) => void) | undefined;

  /** 当前主题：构造时显式给出的优先，否则按文档的 theme.id 选预设。 */
  private theme: Theme = defaultTheme;
  /** 当前主题下与图元无关的颜色（高亮、描边兜底）。 */
  private colors: ThemeColors = themeColors(defaultTheme);

  constructor(
    private readonly container: HTMLElement,
    private readonly explicitTheme?: Theme,
    private readonly options: WebRendererOptions = {}
  ) {}

  mount(engine: PlaybackEngine): void {
    this.theme = this.explicitTheme ?? themeForId(engine.document.theme?.id);
    this.colors = themeColors(this.theme);
    if (this.clickHandler) this.container.removeEventListener("click", this.clickHandler);
    this.clickHandler = undefined;
    this.container.replaceChildren();
    this.elements.clear();
    this.leafKinds.clear();
    this.baseBackgrounds.clear();
    this.animTargets.clear();
    this.applied.clear();
    this.transforms.clear();
    this.cameraTransform = "";
    this.pointerTargets.clear();
    this.appliedParametric.clear();
    this.sliderDrag = undefined;
    if (this.sliderDown) this.container.removeEventListener("pointerdown", this.sliderDown);
    if (this.sliderMove) window.removeEventListener("pointermove", this.sliderMove);
    if (this.sliderUp) {
      window.removeEventListener("pointerup", this.sliderUp);
      window.removeEventListener("pointercancel", this.sliderUp);
    }
    this.sliderDown = undefined;
    this.sliderMove = undefined;
    this.sliderUp = undefined;
    this.narrationText = undefined;
    this.narrationFontSize = undefined;
    this.primed = false;
    const background = this.theme.resolve("canvas.background");
    if (background) this.container.style.background = background;
    // 前景色也走 token：公式等未带 fill 的内容继承它，不依赖宿主 CSS。
    const foreground = this.theme.resolve("text.primary");
    if (foreground) this.container.style.color = foreground;
    const sceneEl = document.createElement("div");
    sceneEl.className = "aniany-scene";
    sceneEl.style.position = "absolute";
    sceneEl.style.top = "0";
    sceneEl.style.left = "0";
    sceneEl.style.width = "100%";
    sceneEl.style.height = "100%";
    // 相机矩阵以左上角为原点（与 screen = (world-c)*zoom + viewport/2 约定一致）。
    sceneEl.style.transformOrigin = "0 0";
    this.sceneEl = sceneEl;
    this.renderNode(engine.scene, sceneEl);
    this.container.appendChild(sceneEl);
    this.uiEl = null;
    if (engine.ui) {
      const uiEl = document.createElement("div");
      uiEl.className = "aniany-ui";
      uiEl.style.position = "absolute";
      uiEl.style.inset = "0";
      // 界面层整体不拦截指针，只有交互触发点 / 展开内容可点。
      uiEl.style.pointerEvents = "none";
      this.renderNode(engine.ui, uiEl);
      this.container.appendChild(uiEl);
      this.uiEl = uiEl;
    }
    this.bindInteractions(engine);
    this.bindSliders(engine);
    this.choiceFeedbackEl = document.createElement("div");
    this.choiceFeedbackEl.className = "aniany-choice-feedback";
    this.choiceFeedbackEl.style.position = "absolute";
    this.choiceFeedbackEl.style.inset = "0";
    this.choiceFeedbackEl.style.pointerEvents = "none";
    this.container.appendChild(this.choiceFeedbackEl);
    this.choiceStatusEl = document.createElement("div");
    this.choiceStatusEl.className = "aniany-choice-status";
    this.choiceStatusEl.style.position = "absolute";
    this.choiceStatusEl.style.inset = "0";
    this.choiceStatusEl.style.pointerEvents = "none";
    this.container.appendChild(this.choiceStatusEl);
    this.choiceActionsEl = document.createElement("div");
    this.choiceActionsEl.className = "aniany-choice-actions";
    this.choiceActionsEl.style.position = "absolute";
    this.choiceActionsEl.style.left = "50%";
    this.choiceActionsEl.style.bottom = "18%";
    this.choiceActionsEl.style.transform = "translateX(-50%)";
    this.choiceActionsEl.style.display = "flex";
    this.choiceActionsEl.style.gap = "8px";
    this.choiceActionsEl.style.pointerEvents = "none";
    this.container.appendChild(this.choiceActionsEl);
    this.sliderEl = document.createElement("div");
    this.sliderEl.className = "aniany-slider";
    this.sliderEl.style.position = "absolute";
    this.sliderEl.style.inset = "0";
    this.sliderEl.style.pointerEvents = "none";
    this.container.appendChild(this.sliderEl);
    const narration = resolveNarrationStyle(this.theme, engine.uiScale);
    if (narration.scrim) {
      this.narrationScrimEl = document.createElement("div");
      this.narrationScrimEl.className = "aniany-narration-scrim";
      this.narrationScrimEl.style.position = "absolute";
      this.narrationScrimEl.style.left = "0";
      this.narrationScrimEl.style.right = "0";
      this.narrationScrimEl.style.bottom = "0";
      this.narrationScrimEl.style.height = `${SUBTITLE_LAYOUT.scrimHeightRatio * 100}%`;
      this.narrationScrimEl.style.backgroundImage = narration.scrim;
      this.narrationScrimEl.style.pointerEvents = "none";
      this.narrationScrimEl.style.display = "none";
      // 遮罩必须压在字幕下方、交互控件下方；插在选择题反馈之前。
      this.container.insertBefore(this.narrationScrimEl, this.choiceFeedbackEl ?? null);
    }
    this.narrationEl = document.createElement("div");
    this.narrationEl.className = "aniany-narration";
    // 字幕固定在底部安全区（屏幕空间，不受相机影响），居中、限宽、不挡交互。
    this.narrationEl.style.position = "absolute";
    this.narrationEl.style.left = "50%";
    this.narrationEl.style.transform = "translateX(-50%)";
    // 绝对定位 + left:50% 时只给 maxWidth 会按半宽收缩；显式给宽度才能用满字幕带。
    this.narrationEl.style.width = `${SUBTITLE_LAYOUT.maxWidthRatio * 100}%`;
    this.narrationEl.style.maxWidth = `${SUBTITLE_LAYOUT.maxWidthRatio * 100}%`;
    // 贴近底边：落在布局预留的底部字幕带（SAFE_AREA_RATIO.bottom）内，单行不压画面内容。
    this.narrationEl.style.bottom = `${SUBTITLE_LAYOUT.bottomRatio * 100}%`;
    this.narrationEl.style.textAlign = "center";
    this.narrationEl.style.lineHeight = String(SUBTITLE_LAYOUT.lineHeight);
    this.narrationEl.style.pointerEvents = "none";
    this.narrationEl.style.whiteSpace = "normal";
    this.narrationEl.style.overflowWrap = "break-word";
    this.narrationEl.style.color = narration.color ?? "";
    if (narration.shadow) this.narrationEl.style.textShadow = shadowCss(narration.shadow);
    if (narration.fontSize) this.narrationEl.style.fontSize = `${narration.fontSize}px`;
    this.narrationFontSize = narration.fontSize;
    if (narration.fontFamily) this.narrationEl.style.fontFamily = narration.fontFamily;
    this.narrationTextEl = document.createElement("span");
    this.narrationTextEl.className = "aniany-narration-text";
    this.narrationTextEl.style.display = "inline-block";
    this.narrationTextEl.style.maxWidth = "100%";
    this.narrationTextEl.style.whiteSpace = "normal";
    this.narrationTextEl.style.overflowWrap = "break-word";
    // 没有 scrim 的主题退回整块底板；不再按行拆成多个胶囊。
    if (!narration.scrim && narration.background) {
      const { padding, radius } = SUBTITLE_LAYOUT;
      this.narrationTextEl.style.background = narration.background;
      this.narrationTextEl.style.padding = `${padding.y}em ${padding.x}em`;
      this.narrationTextEl.style.borderRadius = `${radius}em`;
    }
    this.narrationEl.appendChild(this.narrationTextEl);
    this.container.appendChild(this.narrationEl);
  }

  private renderNode(node: KernelNode, parent: HTMLElement): void {
    if (node.kind === "group") {
      const el = document.createElement("div");
      el.className = "aniany-group";
      el.style.position = "absolute";
      if (node.opacity !== undefined) el.style.opacity = String(node.opacity);
      if (node.clip) this.applyClip(el, node.clip);
      if (node.id) {
        this.register(el, node.id, "group");
        if (!this.animTargets.has(node.id)) this.animTargets.set(node.id, el);
      }
      for (const child of node.children) this.renderNode(child, el);
      parent.appendChild(el);
    } else if (node.kind === "transform") {
      const el = document.createElement("div");
      el.className = "aniany-transform";
      el.style.position = "absolute";
      el.style.transform = matrixString(node.matrix);
      // 记录 child 的 transform 包装：动画矩阵（基础矩阵 + delta，由 FramePlan 给出）写在包装上。
      const childId = (node.child as { id?: string }).id;
      if (childId) this.animTargets.set(childId, el);
      this.renderNode(node.child, el);
      parent.appendChild(el);
    } else {
      const el = this.createElementForShape(node.shape, node.paint);
      if (node.id) {
        this.register(el, node.id, node.shape.kind);
        if (!this.animTargets.has(node.id)) this.animTargets.set(node.id, el);
      }
      parent.appendChild(el);
    }
  }

  /**
   * 交互：点触发点切换展开；展开中的内容再点一次关闭。
   * 有命中区域（compile 给出）时由 runtime 的 hitTest 判定点中了什么，与其他渲染端一致；
   * 旧 playable 没有命中区域，退回按元素点击。元素上的指针样式与 data-interactive 两种情况都保留（宿主靠它区分点击对象）。
   */
  private bindInteractions(engine: PlaybackEngine): void {
    const toggle = (id: string) => {
      const revealed = engine.toggleInteraction(id);
      this.render(engine);
      this.options.onInteraction?.(id, revealed);
    };
    for (const interaction of engine.reveals) {
      const byElement = !interaction.hitAreas;
      const trigger = this.elements.get(interaction.trigger);
      if (trigger) {
        trigger.style.pointerEvents = "auto";
        trigger.style.cursor = "pointer";
        // 宿主据此区分「点到了交互元素」与「点了画面空白处」（如播放器点画面呼出控制栏）。
        trigger.dataset.interactive = "true";
        if (byElement) trigger.addEventListener("click", () => toggle(interaction.id));
      }
      for (const targetId of interaction.targets) {
        const target = this.elements.get(targetId);
        if (!target) continue;
        target.dataset.interactive = "true";
        if (byElement) {
          target.addEventListener("click", () => {
            if (engine.state().revealed.includes(interaction.id)) toggle(interaction.id);
          });
        }
      }
    }
    if (!engine.reveals.some((interaction) => interaction.hitAreas) && engine.choices.length === 0) return;
    this.clickHandler = (event: MouseEvent) => {
      // 容器本地坐标（去掉宿主对容器的 CSS 缩放）= 界面层 DOM 的定位坐标 = 视口像素。
      const rect = this.container.getBoundingClientRect();
      const sx = rect.width > 0 ? this.container.offsetWidth / rect.width : 1;
      const sy = rect.height > 0 ? this.container.offsetHeight / rect.height : 1;
      const hit = hitTest(engine, { x: (event.clientX - rect.left) * sx, y: (event.clientY - rect.top) * sy });
      if (!hit) return;
      if (hit.role === "option" && hit.optionId) {
        const envelope = engine.choices.find((candidate) => candidate.id === hit.interactionId);
        const payload = envelope ? choicePayload(envelope) : undefined;
        if (!payload) return;
        if (payload.multiple) {
          engine.toggleChoice(hit.interactionId, hit.optionId);
          this.render(engine);
          return;
        }
        const correct = engine.answerChoice(hit.interactionId, [hit.optionId]);
        this.render(engine);
        this.options.onChoice?.(hit.interactionId, [hit.optionId], correct);
        return;
      }
      toggle(hit.interactionId);
    };
    this.container.addEventListener("click", this.clickHandler);
  }

  private register(el: HTMLElement, id: string, kind: Shape["kind"] | "group"): void {
    el.dataset.id = id;
    el.style.opacity = "0";
    this.elements.set(id, el);
    this.leafKinds.set(id, kind);
    if (el.style.background) this.baseBackgrounds.set(id, el.style.background);
  }

  private applyClip(el: HTMLElement, shape: Shape): void {
    const d = shapeToPath(shape);
    if (!d) return;
    const clip = `path("${d}")`;
    el.style.clipPath = clip;
    // Safari 旧版本。
    (el.style as CSSStyleDeclaration & { webkitClipPath?: string }).webkitClipPath = clip;
  }

  private createElementForShape(shape: Shape, paint: Paint[]): HTMLElement {
    const el = document.createElement("div");
    el.className = "aniany-leaf";
    el.style.position = "absolute";

    const resolved = resolvePaint(paint, this.theme);
    const fillColor = resolved.fill;
    const { fallbackStroke } = this.colors;

    if (shape.kind === "text") {
      el.className += " aniany-text";
      el.textContent = shape.runs.map((r) => r.text).join("");
      // absolute 元素在宽度为 0 的 transform 容器里会塌陷折行，按内容宽度撑开、不折行。
      el.style.width = "max-content";
      el.style.whiteSpace = "nowrap";
      const text = resolveTextStyle(shape, this.theme, fillColor);
      if (text.fontSize) el.style.fontSize = `${text.fontSize}px`;
      if (text.fontFamily) el.style.fontFamily = text.fontFamily;
      if (text.weight) el.style.fontWeight = text.weight === "bold" ? "700" : "400";
      if (text.textAlign) el.style.textAlign = text.textAlign;
      if (text.lineHeight) el.style.lineHeight = String(text.lineHeight);
      if (text.dividerColor !== undefined) {
        el.style.paddingBottom = "6px";
        el.style.borderBottom = `2px solid ${text.dividerColor}`;
      }
      if (fillColor) el.style.color = fillColor;
    } else if (shape.kind === "image") {
      el.className += " aniany-equation";
      const ref = shape.assetRef;
      if (ref.startsWith("<svg")) {
        // MathJax 真 SVG 资产（跨端自包含）：直接内联。
        el.innerHTML = ref;
      } else if (ref.startsWith("formula:")) {
        // 占位兜底：KaTeX 渲染 latex。
        el.style.fontSize = "30px";
        const latex = ref.slice("formula:".length);
        if (latex) {
          try {
            katex.render(latex, el, { throwOnError: false });
          } catch {
            el.textContent = latex;
          }
        }
      } else {
        el.textContent = ref;
      }
      if (fillColor) el.style.color = fillColor;
    } else if (shape.kind === "rect" || shape.kind === "ellipse") {
      el.style.width = `${shape.size.width}px`;
      el.style.height = `${shape.size.height}px`;
      el.style.border = `1px solid ${resolved.stroke ?? fallbackStroke}`;
      const stops = resolved.gradient;
      if (stops) el.style.background = `linear-gradient(to bottom, ${stops[0]}, ${stops[1]})`;
      else if (fillColor) el.style.background = fillColor;
      if (shape.kind === "ellipse") el.style.borderRadius = "50%";
      else if (shape.corner !== undefined) el.style.borderRadius = `${shape.corner}px`;
      el.className += shape.kind === "ellipse" ? " aniany-ellipse" : " aniany-rect";
    } else {
      // path：内嵌 SVG。
      // 内联 <svg> 默认 viewport 300×150 且会裁剪；示意图路径（含负坐标/大坐标）
      // 必须 overflow: visible + 1×1 视口，否则会被裁成碎片。
      const svg = document.createElementNS("http://www.w3.org/2000/svg", "svg");
      svg.style.position = "absolute";
      svg.style.left = "0";
      svg.style.top = "0";
      svg.style.overflow = "visible";
      svg.setAttribute("width", "1");
      svg.setAttribute("height", "1");
      const p = document.createElementNS("http://www.w3.org/2000/svg", "path");
      p.setAttribute("d", shape.d);
      // 只有声明了描边才画 stroke：fill-only 图元（箭头、端点、公式字形）不能凭空多一圈
      // 兜底色的描边，否则字重和形状都会被改掉。兜底色只用于「声明了描边但主题解析不出颜色」。
      const strokeAttr = resolved.hasStroke ? (resolved.stroke ?? fallbackStroke) : "none";
      const gradientId = resolved.gradient ? this.gradientFor(resolved.gradient, svg) : undefined;
      const fillAttr = gradientId ? `url(#${gradientId})` : (fillColor ?? "none");
      p.setAttribute("stroke", strokeAttr);
      p.dataset.stroke = strokeAttr;
      p.dataset.fill = fillAttr;
      if (resolved.strokeWidth) p.setAttribute("stroke-width", String(resolved.strokeWidth));
      if (resolved.dash) p.setAttribute("stroke-dasharray", resolved.dash.join(" "));
      p.setAttribute("fill", fillAttr);
      // 只有填充、没有描边的形状（如箭头）：画出（draw）时不走描边，最后淡入。
      if (!resolved.hasStroke) p.dataset.fillOnly = "1";
      svg.appendChild(p);
      el.appendChild(svg);
      el.className += " aniany-path";
    }
    const shadow = resolved.shadow ? shadowCss(resolved.shadow) : undefined;
    if (shadow) {
      // 盒子用 box-shadow（跟随圆角），路径与文字用 drop-shadow（跟随形状）。
      if (shape.kind === "rect" || shape.kind === "ellipse") el.style.boxShadow = shadow;
      else el.style.filter = `drop-shadow(${shadow})`;
    }
    return el;
  }

  /** 给路径建自上而下的线性渐变（定义放在该路径自己的 svg 里），返回渐变 id。 */
  private gradientFor(stops: [string, string], svg: SVGSVGElement): string {
    const ns = "http://www.w3.org/2000/svg";
    const id = `aniany-gradient-${++gradientSeq}`;
    const defs = document.createElementNS(ns, "defs");
    const gradient = document.createElementNS(ns, "linearGradient");
    gradient.setAttribute("id", id);
    gradient.setAttribute("x1", "0");
    gradient.setAttribute("y1", "0");
    gradient.setAttribute("x2", "0");
    gradient.setAttribute("y2", "1");
    stops.forEach((color, i) => {
      const stop = document.createElementNS(ns, "stop");
      stop.setAttribute("offset", String(i));
      stop.setAttribute("stop-color", color);
      gradient.appendChild(stop);
    });
    defs.appendChild(gradient);
    svg.appendChild(defs);
    return id;
  }

  render(engine: PlaybackEngine): void {
    const frame = buildFrame(engine);

    // 相机：矩阵作用在场景包装层；无相机时清空（identity，保持旧行为）。只写变化。
    if (this.sceneEl) {
      const camera = frame.camera ? `matrix(${frame.camera.a},0,0,${frame.camera.d},${frame.camera.e},${frame.camera.f})` : "";
      if (camera !== this.cameraTransform) {
        this.sceneEl.style.transform = camera;
        this.cameraTransform = camera;
      }
    }

    // 动画矩阵：wrapper / self 两张表覆盖了全部动画目标，只写值变了的（通常每帧个位数）。
    for (const table of [frame.wrapper, frame.self] as const) {
      for (const [id, matrix] of table) {
        const el = this.animTargets.get(id);
        if (!el) continue;
        const value = matrixString(matrix);
        if (this.transforms.get(id) === value) continue;
        el.style.transform = value;
        this.transforms.set(id, value);
      }
    }

    // 节点属性：只处理新增/变化的节点。
    for (const [id, node] of frame.nodes) {
      const el = this.elements.get(id);
      if (!el) continue;
      if (sameNodeFrame(this.applied.get(id), node)) continue;
      this.applyNode(id, el, node);
      this.applied.set(id, node);
    }
    // 已经退出本帧计划的节点：恢复默认（清掉不透明度 / 高亮），只做一次。
    for (const id of [...this.applied.keys()]) {
      if (frame.nodes.has(id)) continue;
      const el = this.elements.get(id);
      if (el) this.applyNode(id, el, undefined);
      this.applied.delete(id);
    }
    // 首帧：把 register() 的兜底 0 清掉，让静态可见的节点回到「跟随父级」。
    if (!this.primed) {
      this.primed = true;
      for (const [id, el] of this.elements) {
        if (!frame.nodes.has(id)) el.style.opacity = "";
      }
    }

    // 展开中的内容可点击（关闭）；其余界面元素不拦截指针。只写变化。
    for (const interaction of engine.reveals) {
      const open = frame.revealed.includes(interaction.id);
      for (const targetId of interaction.targets) {
        if (this.pointerTargets.get(targetId) === open) continue;
        const target = this.elements.get(targetId);
        if (!target) continue;
        target.style.pointerEvents = open ? "auto" : "";
        this.pointerTargets.set(targetId, open);
      }
    }

    this.applyParametric(engine);
    this.applyChoicePauseVisibility(engine, frame);
    this.renderSliders(engine, frame);
    this.renderChoiceFeedback(engine, frame);
    this.renderChoiceActions(engine);
    if (this.narrationTextEl) {
      const text = frame.narration ?? "";
      if (text !== this.narrationText) {
        this.narrationTextEl.textContent = text;
        // 没有旁白时不显示空底板 / 空遮罩。
        this.narrationTextEl.style.display = text ? "" : "none";
        if (this.narrationScrimEl) this.narrationScrimEl.style.display = text ? "" : "none";
        const fontSize = this.narrationFontSize;
        if (fontSize) {
          const fitted = narrationFontFit(text, fontSize, engine.viewport?.width ?? 0);
          this.narrationEl!.style.fontSize = `${Math.round(fitted)}px`;
        }
        this.narrationText = text;
      }
    }
  }

  private localPoint(event: { clientX: number; clientY: number }): { x: number; y: number } {
    const rect = this.container.getBoundingClientRect();
    const sx = rect.width > 0 ? this.container.offsetWidth / rect.width : 1;
    const sy = rect.height > 0 ? this.container.offsetHeight / rect.height : 1;
    return { x: (event.clientX - rect.left) * sx, y: (event.clientY - rect.top) * sy };
  }

  private toWorld(engine: PlaybackEngine, point: { x: number; y: number }): { x: number; y: number } {
    const vp = engine.viewport;
    const cam = engine.state().camera;
    if (!cam || !vp) return point;
    return { x: (point.x - vp.width / 2) / cam.zoom + cam.cx, y: (point.y - vp.height / 2) / cam.zoom + cam.cy };
  }

  private areaToScreen(
    area: HitArea,
    camera: { a: number; b: number; c: number; d: number; e: number; f: number } | undefined
  ): { x: number; y: number; width: number; height: number } {
    if (area.space === "screen" || !camera) return area;
    return {
      x: camera.a * area.x + camera.c * area.y + camera.e,
      y: camera.b * area.x + camera.d * area.y + camera.f,
      width: area.width * camera.a,
      height: area.height * camera.d,
    };
  }

  private sliderAt(engine: PlaybackEngine, point: { x: number; y: number }): SliderInteractionPayload | undefined {
    const vp = engine.viewport;
    const cam = engine.state().camera;
    const screenOf = (area: HitArea): { x: number; y: number; width: number; height: number } => {
      if (area.space === "screen" || !cam || !vp) return area;
      return {
        x: (area.x - cam.cx) * cam.zoom + vp.width / 2,
        y: (area.y - cam.cy) * cam.zoom + vp.height / 2,
        width: area.width * cam.zoom,
        height: area.height * cam.zoom,
      };
    };
    for (const envelope of engine.sliders) {
      const payload = sliderPayload(envelope);
      if (!payload) continue;
      const area = screenOf(payload.track);
      if (point.x >= area.x && point.x <= area.x + area.width && point.y >= area.y && point.y <= area.y + area.height) return payload;
    }
    return undefined;
  }

  private bindSliders(engine: PlaybackEngine): void {
    if (engine.sliders.length === 0) return;
    // 统一用 Pointer Events：鼠标 / 触屏 / 手写笔走同一条拖动路径。
    this.container.style.touchAction = "none";
    this.sliderDown = (event: PointerEvent) => {
      const point = this.localPoint(event);
      const payload = this.sliderAt(engine, point);
      if (!payload) return;
      event.preventDefault();
      event.stopPropagation();
      this.sliderDrag = payload;
      this.dragTo(engine, point);
      if (typeof event.pointerId === "number") {
        (this.container as HTMLElement & { setPointerCapture?: (id: number) => void }).setPointerCapture?.(event.pointerId);
      }
      this.sliderMove = (move: PointerEvent) => this.dragTo(engine, this.localPoint(move));
      this.sliderUp = () => {
        this.sliderDrag = undefined;
        if (this.sliderMove) window.removeEventListener("pointermove", this.sliderMove);
        if (this.sliderUp) {
          window.removeEventListener("pointerup", this.sliderUp);
          window.removeEventListener("pointercancel", this.sliderUp);
        }
        this.sliderMove = undefined;
        this.sliderUp = undefined;
      };
      window.addEventListener("pointermove", this.sliderMove);
      window.addEventListener("pointerup", this.sliderUp);
      window.addEventListener("pointercancel", this.sliderUp);
    };
    this.container.addEventListener("pointerdown", this.sliderDown);
  }

  private dragTo(engine: PlaybackEngine, point: { x: number; y: number }): void {
    const payload = this.sliderDrag;
    if (!payload) return;
    const world = this.toWorld(engine, point);
    const ratio = Math.max(0, Math.min(1, (world.x - payload.track.x) / payload.track.width));
    engine.setParameter(payload.parameter, payload.min + ratio * (payload.max - payload.min));
    this.render(engine);
  }

  /** 参数化路径：按 runtime 参数在烘焙档之间取样，写回内核 path 元素的 d。 */
  private applyParametric(engine: PlaybackEngine): void {
    const document = engine.document;
    if (document.schemaVersion !== "playable/3" || !document.parametric) return;
    for (const [nodeId, curve] of Object.entries(document.parametric)) {
      if (curve.kind !== "baked") continue;
      const value = engine.parameter(curve.parameter);
      if (value === undefined) continue;
      const path = sampleBakedPath(curve, value);
      if (this.appliedParametric.get(nodeId) === path) continue;
      const el = this.elements.get(nodeId);
      const pathEl = el?.querySelector("path");
      if (!pathEl) continue;
      pathEl.setAttribute("d", path);
      this.appliedParametric.set(nodeId, path);
    }
  }

  private renderSliders(engine: PlaybackEngine, frame: { camera?: { a: number; b: number; c: number; d: number; e: number; f: number } }): void {
    const layer = this.sliderEl;
    if (!layer) return;
    layer.replaceChildren();
    const decimals = (step: number | undefined): number => {
      if (!step) return 2;
      const text = String(step);
      return text.includes(".") ? Math.min(4, text.split(".")[1]!.length) : 0;
    };
    for (const envelope of engine.sliders) {
      const payload = sliderPayload(envelope);
      if (!payload) continue;
      const value = engine.parameter(payload.parameter) ?? payload.value;
      const area = this.areaToScreen(payload.track, frame.camera);
      const track = document.createElement("div");
      track.style.position = "absolute";
      track.style.left = `${area.x}px`;
      track.style.top = `${area.y + area.height / 2 - 3}px`;
      track.style.width = `${area.width}px`;
      track.style.height = "6px";
      track.style.borderRadius = "3px";
      track.style.background = this.theme.resolve("interaction.state.idle") ?? "";
      const ratio = payload.max === payload.min ? 0 : (value - payload.min) / (payload.max - payload.min);
      const thumb = document.createElement("div");
      thumb.style.position = "absolute";
      thumb.style.left = `${area.x + ratio * area.width - 9}px`;
      thumb.style.top = `${area.y + area.height / 2 - 9}px`;
      thumb.style.width = "18px";
      thumb.style.height = "18px";
      thumb.style.borderRadius = "50%";
      thumb.style.background = this.theme.resolve("interaction.state.hover") ?? "";
      thumb.style.border = `2px solid ${this.theme.resolve("ui.paper.surface") ?? "transparent"}`;
      thumb.style.pointerEvents = "auto";
      thumb.style.cursor = "grab";
      thumb.tabIndex = 0;
      thumb.setAttribute("role", "slider");
      thumb.setAttribute("aria-valuemin", String(payload.min));
      thumb.setAttribute("aria-valuemax", String(payload.max));
      thumb.setAttribute("aria-valuenow", String(value));
      thumb.setAttribute("aria-valuetext", value.toFixed(decimals(payload.step)));
      thumb.dataset.slider = payload.parameter;
      const step = payload.step ?? (payload.max - payload.min) / 20;
      thumb.addEventListener("keydown", (event) => {
        const delta = event.key === "ArrowRight" || event.key === "ArrowUp" ? step : event.key === "ArrowLeft" || event.key === "ArrowDown" ? -step : 0;
        if (delta !== 0) {
          event.preventDefault();
          engine.setParameter(payload.parameter, value + delta);
          this.render(engine);
          (this.sliderEl?.querySelector(`[data-slider="${payload.parameter}"]`) as HTMLElement | null)?.focus();
          return;
        }
        if (event.key === "Home" || event.key === "End") {
          event.preventDefault();
          engine.setParameter(payload.parameter, event.key === "Home" ? payload.min : payload.max);
          this.render(engine);
          (this.sliderEl?.querySelector(`[data-slider="${payload.parameter}"]`) as HTMLElement | null)?.focus();
        }
      });
      const label = document.createElement("span");
      label.textContent = value.toFixed(decimals(payload.step));
      label.style.position = "absolute";
      label.style.left = `${area.x + ratio * area.width}px`;
      label.style.top = `${area.y - 18}px`;
      label.style.transform = "translateX(-50%)";
      label.style.fontSize = "12px";
      label.style.color = this.theme.resolve("ui.ink.900") ?? "";
      label.style.background = this.theme.resolve("ui.paper.surface") ?? "";
      label.style.padding = "0 4px";
      label.style.borderRadius = "4px";
      layer.append(track, thumb, label);
    }
  }

  /** 作答暂停时隐藏情景浮层并恢复被压暗的幕，避免题目读不清；继续后恢复时间轴状态。 */
  private applyChoicePauseVisibility(
    engine: PlaybackEngine,
    frame: { nodes: Map<string, { opacity?: number }> }
  ): void {
    const active = engine.paused
      ? engine.choices.find((envelope) => {
          const state = engine.choiceState(envelope.id);
          return state !== undefined && !state.submitted;
        })
      : undefined;
    const payload = active ? choicePayload(active) : undefined;
    const hide = new Set(payload?.hideWhenPaused ?? []);
    const undim = new Set(payload?.undimWhenPaused ?? []);
    const restore = (current: Set<string>, next: Set<string>): void => {
      for (const id of current) {
        if (next.has(id)) continue;
        const el = this.elements.get(id);
        if (!el) continue;
        const opacity = frame.nodes.get(id)?.opacity;
        el.style.opacity = opacity === undefined ? "" : String(opacity);
      }
    };
    restore(this.pausedHidden, hide);
    restore(this.pausedUndim, undim);
    for (const id of hide) {
      const el = this.elements.get(id);
      if (el) el.style.opacity = "0";
    }
    for (const id of undim) {
      const el = this.elements.get(id);
      if (el) el.style.opacity = "1";
    }
    this.pausedHidden = hide;
    this.pausedUndim = undim;
  }

  /** 选择题作答反馈：选中项 / 答错时补上正确项，用世界坐标命中区经相机换到屏幕。 */
  private renderChoiceFeedback(engine: PlaybackEngine, frame: { camera?: { a: number; b: number; c: number; d: number; e: number; f: number } }): void {
    const layer = this.choiceFeedbackEl;
    if (!layer) return;
    layer.replaceChildren();
    this.choiceStatusEl?.replaceChildren();
    if (engine.choices.length === 0) return;
    const toScreen = (area: { x: number; y: number; width: number; height: number; space: "screen" | "world" }) => {
      if (area.space === "screen" || !frame.camera) return area;
      const m = frame.camera;
      return {
        x: m.a * area.x + m.c * area.y + m.e,
        y: m.b * area.x + m.d * area.y + m.f,
        width: area.width * m.a,
        height: area.height * m.d,
        space: "screen" as const,
      };
    };
    let statusIndex = 0;
    for (const envelope of engine.choices) {
      const state = engine.choiceState(envelope.id);
      const payload = choicePayload(envelope);
      if (!state || !payload) continue;
      if (state.submitted && state.correct !== undefined) {
        const size = Math.max(34, Math.round(34 * engine.uiScale));
        const badge = document.createElement("div");
        badge.className = "aniany-choice-status-badge";
        badge.textContent = state.correct ? "✓" : "✗";
        badge.style.position = "absolute";
        badge.style.right = "3%";
        badge.style.top = `calc(3% + ${statusIndex * (size + 10)}px)`;
        badge.style.width = `${size}px`;
        badge.style.height = `${size}px`;
        badge.style.borderRadius = "50%";
        badge.style.display = "grid";
        badge.style.placeItems = "center";
        badge.style.fontSize = `${Math.round(size * 0.55)}px`;
        badge.style.fontWeight = "700";
        badge.style.background = this.theme.resolve(state.correct ? "interaction.state.correct" : "interaction.state.wrong") ?? "";
        badge.style.color = this.theme.resolve("ui.paper.surface") ?? "";
        this.choiceStatusEl?.appendChild(badge);
        statusIndex += 1;
      }
      const selected = new Set(state.selected);
      for (const option of payload.options) {
        // compile 已生成状态层时由 runtime 切可见性；旧 payload 保留自绘兜底。
        if (option.states) continue;
        const chosen = selected.has(option.id);
        if (!state.submitted && !chosen) continue;
        if (state.submitted && !chosen && state.correct !== false) continue;
        if (state.submitted && !chosen && !option.correct) continue;
        const area = toScreen(option.hitArea);
        const el = document.createElement("div");
        el.style.position = "absolute";
        el.style.left = `${area.x}px`;
        el.style.top = `${area.y}px`;
        el.style.width = `${area.width}px`;
        el.style.height = `${area.height}px`;
        el.style.borderRadius = "8px";
        const tint = !state.submitted
          ? "interaction.state.hoverFill"
          : option.correct
            ? "interaction.state.correctFill"
            : "interaction.state.wrongFill";
        const line = !state.submitted
          ? "interaction.state.hover"
          : option.correct
            ? "interaction.state.correct"
            : "interaction.state.wrong";
        el.style.background = this.theme.resolve(tint) ?? "";
        el.style.border = `2px solid ${this.theme.resolve(line) ?? "transparent"}`;
        layer.appendChild(el);
      }
    }
  }

  /** 作答控件：选择题的提交/跳过，或填空题的输入行；到作答点后出现。 */
  private renderChoiceActions(engine: PlaybackEngine): void {
    const layer = this.choiceActionsEl;
    if (!layer) return;
    layer.replaceChildren();

    const assignment = engine.assignmentInteractions.find((candidate) => {
      const state = candidate.kind === "drag" ? engine.dragState(candidate.id) : engine.matchState(candidate.id);
      const payload = candidate.kind === "drag" ? dragPayload(candidate) : matchPayload(candidate);
      if (!state || !payload) return false;
      if (state.submitted) return engine.position < payload.pauseAt + 2000;
      return engine.position >= payload.pauseAt;
    });
    if (assignment) {
      this.renderMatchAction(engine, assignment, layer);
      return;
    }

    const fill = engine.fills.find((candidate) => {
      const payload = fillPayload(candidate);
      const state = engine.fillState(candidate.id) ?? engine.fillBlanksState(candidate.id);
      if (!state || !payload) return false;
      if (state.submitted) return engine.position < payload.pauseAt + 2000;
      return engine.position >= payload.pauseAt;
    });
    if (fill) {
      this.renderFillAction(engine, fill, layer);
      return;
    }

    const text = engine.texts.find((candidate) => {
      const state = engine.textState(candidate.id);
      const payload = textPayload(candidate);
      if (!state || !payload) return false;
      if (state.submitted) return engine.position < payload.pauseAt + 2000;
      return engine.position >= payload.pauseAt;
    });
    if (text) {
      this.renderTextAction(engine, text, layer);
      return;
    }

    const envelope = engine.choices.find((candidate) => {
      const state = engine.choiceState(candidate.id);
      const payload = choicePayload(candidate);
      return state !== undefined && !state.submitted && payload !== undefined && engine.position >= payload.pauseAt;
    });
    const state = envelope ? engine.choiceState(envelope.id) : undefined;
    const payload = envelope ? choicePayload(envelope) : undefined;
    if (!envelope || !state || !payload) return;
    const styleButton = (button: HTMLButtonElement, primary: boolean): void => {
      button.style.pointerEvents = "auto";
      button.style.borderRadius = "8px";
      button.style.padding = "6px 14px";
      button.style.font = "inherit";
      button.style.cursor = "pointer";
      button.style.border = `1px solid ${this.theme.resolve("interaction.state.idle") ?? "transparent"}`;
      if (primary) {
        button.style.background = this.theme.resolve("interaction.state.hover") ?? "";
        button.style.color = this.theme.resolve("ui.paper.surface") ?? "";
        button.style.borderColor = this.theme.resolve("interaction.state.hover") ?? "";
      } else {
        button.style.background = this.theme.resolve("ui.paper.surface") ?? "";
        button.style.color = this.theme.resolve("ui.ink.900") ?? "";
      }
      button.style.opacity = button.disabled ? "0.4" : "";
    };

    const hint = document.createElement("span");
    hint.textContent = payload.multiple ? "多选题" : "单选题";
    hint.style.pointerEvents = "none";
    hint.style.alignSelf = "center";
    hint.style.fontSize = "12px";
    hint.style.color = this.theme.resolve("ui.ink.500") ?? "";

    const submit = document.createElement("button");
    submit.textContent = "提交";
    submit.disabled = state.selected.length === 0;
    styleButton(submit, true);
    submit.addEventListener("click", (event) => {
      event.stopPropagation();
      const correct = engine.submitChoice(envelope.id);
      if (correct === undefined) return;
      this.render(engine);
      this.options.onChoice?.(envelope.id, state.selected, correct);
    });

    const skip = document.createElement("button");
    skip.textContent = "跳过";
    styleButton(skip, false);
    skip.addEventListener("click", (event) => {
      event.stopPropagation();
      if (!engine.skipChoice(envelope.id)) return;
      this.render(engine);
    });

    layer.append(hint, submit, skip);
  }

  private renderMatchAction(
    engine: PlaybackEngine,
    envelope: PlaybackEngine["assignmentInteractions"][number],
    layer: HTMLElement
  ): void {
    const drag = envelope.kind === "drag";
    const state = drag ? engine.dragState(envelope.id) : engine.matchState(envelope.id);
    const payload = drag ? dragPayload(envelope) : matchPayload(envelope);
    if (!state || !payload) return;
    if (this.matchSelected && this.matchSelected.interactionId !== envelope.id) this.matchSelected = undefined;

    const panel = document.createElement("div");
    panel.dataset.matchPanel = "true";
    if (drag) panel.dataset.dragPanel = "true";
    panel.style.pointerEvents = "auto";
    panel.style.display = "flex";
    panel.style.flexDirection = "column";
    panel.style.gap = "10px";
    panel.style.padding = "10px 14px";
    panel.style.borderRadius = "12px";
    panel.style.background = this.theme.resolve("ui.paper.surface") ?? "";
    panel.style.maxWidth = "90%";
    const border = !state.submitted
      ? "interaction.state.idle"
      : state.correct === undefined
        ? "interaction.state.idle"
        : state.correct
          ? "interaction.state.correct"
          : "interaction.state.wrong";
    panel.style.border = `2px solid ${this.theme.resolve(border) ?? "transparent"}`;

    if (payload.label) {
      const label = document.createElement("span");
      label.textContent = payload.label;
      label.style.fontSize = "13px";
      label.style.color = this.theme.resolve("ui.ink.900") ?? "";
      panel.appendChild(label);
    }

    const assignedByTarget = new Map<string, string[]>();
    for (const [itemId, targetId] of Object.entries(state.assignments)) {
      const item = payload.items.find((candidate) => candidate.id === itemId);
      if (!item) continue;
      assignedByTarget.set(targetId, [...(assignedByTarget.get(targetId) ?? []), item.label]);
    }

    const targets = document.createElement("div");
    targets.style.display = "flex";
    targets.style.flexWrap = "wrap";
    targets.style.gap = "8px";
    for (const target of payload.targets) {
      const box = document.createElement("button");
      box.dataset.matchTarget = target.id;
      box.textContent = target.label;
      const assigned = assignedByTarget.get(target.id) ?? [];
      if (assigned.length > 0) box.textContent += `：${assigned.join("、")}`;
      box.style.pointerEvents = "auto";
      box.style.minWidth = "80px";
      box.style.maxWidth = "240px";
      box.style.whiteSpace = "normal";
      box.style.lineHeight = "1.35";
      box.style.textAlign = "left";
      box.style.padding = "6px 10px";
      box.style.borderRadius = "8px";
      box.style.font = "inherit";
      box.style.cursor = state.submitted ? "default" : "pointer";
      box.style.border = `1px dashed ${this.theme.resolve("interaction.state.idle") ?? "transparent"}`;
      box.style.background = this.theme.resolve("interaction.state.idleFill") ?? "";
      box.style.color = this.theme.resolve("ui.ink.900") ?? "";
      if (!state.submitted) {
        box.addEventListener("click", (event) => {
          event.stopPropagation();
          if (!this.matchSelected || this.matchSelected.interactionId !== envelope.id) return;
          const assignedOk = drag
            ? engine.assignDrag(envelope.id, this.matchSelected.itemId, target.id)
            : engine.assignMatch(envelope.id, this.matchSelected.itemId, target.id);
          if (!assignedOk) return;
          this.matchSelected = undefined;
          this.render(engine);
        });
        if (drag) {
          box.addEventListener("dragover", (event) => event.preventDefault());
          box.addEventListener("drop", (event) => {
            event.preventDefault();
            const itemId = event.dataTransfer?.getData("text/plain") || this.dragItem?.itemId;
            if (!itemId) return;
            engine.assignDrag(envelope.id, itemId, target.id);
            this.dragItem = undefined;
            this.render(engine);
          });
        }
      }
      targets.appendChild(box);
    }
    panel.appendChild(targets);

    const items = document.createElement("div");
    items.style.display = "flex";
    items.style.flexWrap = "wrap";
    items.style.gap = "8px";
    for (const item of payload.items) {
      const chip = document.createElement("button");
      chip.dataset.matchItem = item.id;
      const targetId = state.assignments[item.id];
      const target = targetId ? payload.targets.find((candidate) => candidate.id === targetId) : undefined;
      chip.textContent = target ? `${item.label} → ${target.label}` : item.label;
      const selected = this.matchSelected?.interactionId === envelope.id && this.matchSelected.itemId === item.id;
      const correct = state.submitted ? payload.correct[item.id] === targetId : undefined;
      chip.style.pointerEvents = "auto";
      chip.style.padding = "6px 12px";
      chip.style.borderRadius = "999px";
      chip.style.font = "inherit";
      chip.style.cursor = state.submitted ? "default" : "pointer";
      const line = state.submitted
        ? correct
          ? "interaction.state.correct"
          : "interaction.state.wrong"
        : selected
          ? "interaction.state.pressed"
          : "interaction.state.idle";
      const fill = state.submitted
        ? correct
          ? "interaction.state.correctFill"
          : "interaction.state.wrongFill"
        : selected
          ? "interaction.state.pressedFill"
          : "ui.paper.surface";
      chip.style.border = `2px solid ${this.theme.resolve(line) ?? "transparent"}`;
      chip.style.background = this.theme.resolve(fill) ?? "";
      chip.style.color = this.theme.resolve("ui.ink.900") ?? "";
      if (!state.submitted) {
        chip.addEventListener("click", (event) => {
          event.stopPropagation();
          this.matchSelected = selected ? undefined : { interactionId: envelope.id, itemId: item.id };
          this.render(engine);
        });
        if (drag) {
          chip.draggable = true;
          chip.addEventListener("dragstart", (event) => {
            this.dragItem = { interactionId: envelope.id, itemId: item.id };
            event.dataTransfer?.setData("text/plain", item.id);
          });
          chip.addEventListener("dragend", () => {
            this.dragItem = undefined;
          });
        }
      }
      items.appendChild(chip);
    }
    panel.appendChild(items);

    if (!state.submitted) {
      const actions = document.createElement("div");
      actions.style.display = "flex";
      actions.style.gap = "8px";
      const submit = document.createElement("button");
      submit.textContent = "提交";
      submit.disabled = payload.items.some((item) => state.assignments[item.id] === undefined);
      submit.style.pointerEvents = "auto";
      submit.style.borderRadius = "8px";
      submit.style.padding = "6px 14px";
      submit.style.font = "inherit";
      submit.style.cursor = "pointer";
      submit.style.border = `1px solid ${this.theme.resolve("interaction.state.hover") ?? "transparent"}`;
      submit.style.background = this.theme.resolve("interaction.state.hover") ?? "";
      submit.style.color = this.theme.resolve("ui.paper.surface") ?? "";
      submit.style.opacity = submit.disabled ? "0.4" : "";
      submit.addEventListener("click", (event) => {
        event.stopPropagation();
        const correct = drag ? engine.submitDrag(envelope.id) : engine.submitMatch(envelope.id);
        if (correct === undefined) return;
        this.render(engine);
        const assignments = (drag ? engine.dragState(envelope.id) : engine.matchState(envelope.id))?.assignments ?? {};
        if (drag) this.options.onDrag?.(envelope.id, assignments, correct);
        else this.options.onMatch?.(envelope.id, assignments, correct);
      });
      const skip = document.createElement("button");
      skip.textContent = "跳过";
      skip.style.pointerEvents = "auto";
      skip.style.borderRadius = "8px";
      skip.style.padding = "6px 12px";
      skip.style.font = "inherit";
      skip.style.cursor = "pointer";
      skip.style.border = `1px solid ${this.theme.resolve("interaction.state.idle") ?? "transparent"}`;
      skip.style.background = this.theme.resolve("ui.paper.surface") ?? "";
      skip.style.color = this.theme.resolve("ui.ink.900") ?? "";
      skip.addEventListener("click", (event) => {
        event.stopPropagation();
        if (!(drag ? engine.skipDrag(envelope.id) : engine.skipMatch(envelope.id))) return;
        this.render(engine);
      });
      actions.append(submit, skip);
      panel.appendChild(actions);
    }

    layer.appendChild(panel);
  }

  private renderFillAction(
    engine: PlaybackEngine,
    envelope: PlaybackEngine["fills"][number],
    layer: HTMLElement
  ): void {
    const payload = fillPayload(envelope);
    if (!payload) return;
    if ("blanks" in payload) {
      this.renderFillBlanksAction(engine, envelope, payload, layer);
      return;
    }
    const state = engine.fillState(envelope.id);
    if (!state) return;
    const panel = document.createElement("div");
    panel.style.pointerEvents = "auto";
    panel.style.display = "flex";
    panel.style.flexWrap = "wrap";
    panel.style.alignItems = "center";
    panel.style.gap = "8px";
    panel.style.padding = "8px 12px";
    panel.style.borderRadius = "10px";
    panel.style.background = this.theme.resolve("ui.paper.surface") ?? "";
    const border = !state.submitted
      ? "interaction.state.idle"
      : state.correct === undefined
        ? "interaction.state.idle"
        : state.correct
          ? "interaction.state.correct"
          : "interaction.state.wrong";
    panel.style.border = `2px solid ${this.theme.resolve(border) ?? "transparent"}`;

    if (payload.label) {
      const label = document.createElement("span");
      label.textContent = payload.label;
      label.style.fontSize = "13px";
      label.style.color = this.theme.resolve("ui.ink.900") ?? "";
      panel.appendChild(label);
    }

    if (state.submitted) {
      const value = document.createElement("span");
      value.textContent = state.value.length > 0 ? `${state.value}${payload.unit ? ` ${payload.unit}` : ""}` : "已跳过";
      value.style.fontSize = "14px";
      value.style.color = this.theme.resolve(state.correct === false ? "interaction.state.wrong" : "interaction.state.correct") ?? "";
      panel.appendChild(value);
      const mark = document.createElement("span");
      mark.textContent = state.correct === true ? "✓" : state.correct === false ? "✗" : "";
      mark.style.color = this.theme.resolve(state.correct === false ? "interaction.state.wrong" : "interaction.state.correct") ?? "";
      panel.appendChild(mark);
      layer.appendChild(panel);
      return;
    }

    const input = document.createElement("input");
    input.type = payload.input === "number" ? "number" : "text";
    input.style.width = "140px";
    input.style.padding = "4px 8px";
    input.style.borderRadius = "6px";
    input.style.border = `1px solid ${this.theme.resolve("interaction.state.idle") ?? "transparent"}`;
    input.style.background = this.theme.resolve("ui.paper.surface") ?? "";
    input.style.color = this.theme.resolve("ui.ink.900") ?? "";
    input.style.font = "inherit";

    const inputLine = document.createElement("span");
    inputLine.style.display = "inline-flex";
    inputLine.style.alignItems = "center";
    inputLine.style.gap = "4px";
    inputLine.appendChild(input);
    if (payload.unit) {
      const unit = document.createElement("span");
      unit.textContent = payload.unit;
      unit.style.fontSize = "14px";
      unit.style.color = this.theme.resolve("ui.ink.700") ?? "";
      inputLine.appendChild(unit);
    }

    const submit = document.createElement("button");
    submit.textContent = "提交";
    submit.disabled = input.value.trim().length === 0;
    input.addEventListener("input", () => {
      submit.disabled = input.value.trim().length === 0;
    });
    submit.style.pointerEvents = "auto";
    submit.style.borderRadius = "8px";
    submit.style.padding = "6px 14px";
    submit.style.font = "inherit";
    submit.style.cursor = "pointer";
    submit.style.border = `1px solid ${this.theme.resolve("interaction.state.hover") ?? "transparent"}`;
    submit.style.background = this.theme.resolve("interaction.state.hover") ?? "";
    submit.style.color = this.theme.resolve("ui.paper.surface") ?? "";
    submit.style.opacity = submit.disabled ? "0.4" : "";
    const answer = () => {
      const correct = engine.answerFill(envelope.id, input.value);
      if (correct === undefined) return;
      this.render(engine);
      this.options.onFill?.(envelope.id, input.value.trim(), correct);
    };
    input.addEventListener("keydown", (event) => {
      if (event.key === "Enter") answer();
    });
    submit.addEventListener("click", (event) => {
      event.stopPropagation();
      answer();
    });

    const skip = document.createElement("button");
    skip.textContent = "跳过";
    skip.style.pointerEvents = "auto";
    skip.style.borderRadius = "8px";
    skip.style.padding = "6px 12px";
    skip.style.font = "inherit";
    skip.style.cursor = "pointer";
    skip.style.border = `1px solid ${this.theme.resolve("interaction.state.idle") ?? "transparent"}`;
    skip.style.background = this.theme.resolve("ui.paper.surface") ?? "";
    skip.style.color = this.theme.resolve("ui.ink.900") ?? "";
    skip.addEventListener("click", (event) => {
      event.stopPropagation();
      if (!engine.skipFill(envelope.id)) return;
      this.render(engine);
    });

    panel.append(inputLine);
    if (payload.keypad) {
      const keypad = document.createElement("div");
      keypad.style.display = "flex";
      keypad.style.flexWrap = "wrap";
      keypad.style.gap = "4px";
      keypad.style.maxWidth = "220px";
      const insert = (text: string) => {
        const start = input.selectionStart ?? input.value.length;
        const end = input.selectionEnd ?? start;
        input.setRangeText(text, start, end, "end");
        input.dispatchEvent(new Event("input", { bubbles: true }));
        input.focus();
      };
      for (const key of ["+", "−", "×", "÷", "=", "<", ">", "(", ")", "^", "√", "π"]) {
        const button = document.createElement("button");
        button.type = "button";
        button.textContent = key;
        button.style.pointerEvents = "auto";
        button.style.minWidth = "28px";
        button.style.padding = "2px 6px";
        button.style.borderRadius = "6px";
        button.style.border = `1px solid ${this.theme.resolve("interaction.state.idle") ?? "transparent"}`;
        button.style.background = this.theme.resolve("ui.paper.surface") ?? "";
        button.style.color = this.theme.resolve("ui.ink.900") ?? "";
        button.style.font = "inherit";
        button.addEventListener("click", (event) => {
          event.stopPropagation();
          insert(key);
        });
        keypad.appendChild(button);
      }
      panel.appendChild(keypad);
    }
    panel.append(submit, skip);
    layer.appendChild(panel);
  }

  /** 多空填空：每个空独立输入，提交后逐空显示对错。 */
  private renderFillBlanksAction(
    engine: PlaybackEngine,
    envelope: PlaybackEngine["fills"][number],
    payload: Extract<ReturnType<typeof fillPayload>, { blanks: unknown[] }>,
    layer: HTMLElement
  ): void {
    const state = engine.fillBlanksState(envelope.id);
    if (!state) return;
    const panel = document.createElement("div");
    panel.style.pointerEvents = "auto";
    panel.style.display = "flex";
    panel.style.flexDirection = "column";
    panel.style.gap = "8px";
    panel.style.padding = "10px 14px";
    panel.style.borderRadius = "10px";
    panel.style.background = this.theme.resolve("ui.paper.surface") ?? "";
    const partial = payload.scoring === "partial";
    const border = !state.submitted
      ? "interaction.state.idle"
      : state.correct === undefined
        ? "interaction.state.idle"
        : state.correct
          ? "interaction.state.correct"
          : partial && state.correctCount > 0
            ? "ui.status.warn"
            : "interaction.state.wrong";
    panel.style.border = `2px solid ${this.theme.resolve(border) ?? "transparent"}`;

    if (payload.label) {
      const label = document.createElement("span");
      label.textContent = payload.label;
      label.style.fontSize = "13px";
      label.style.color = this.theme.resolve("ui.ink.900") ?? "";
      panel.appendChild(label);
    }

    if (state.submitted) {
      const values = new Map(state.blanks.map((blank) => [blank.id, blank]));
      const skipped = state.blanks.every((blank) => blank.value.length === 0);
      if (skipped) {
        const value = document.createElement("span");
        value.textContent = "已跳过";
        value.style.fontSize = "14px";
        panel.appendChild(value);
      } else {
        for (const blank of payload.blanks) {
          const result = values.get(blank.id);
          const row = document.createElement("div");
          row.style.display = "flex";
          row.style.alignItems = "center";
          row.style.gap = "6px";
          if (blank.label) {
            const label = document.createElement("span");
            label.textContent = blank.label;
            label.style.fontSize = "13px";
            label.style.color = this.theme.resolve("ui.ink.700") ?? "";
            row.appendChild(label);
          }
          const value = document.createElement("span");
          value.textContent = `${result?.value ?? ""}${blank.unit ? ` ${blank.unit}` : ""}`;
          value.style.fontSize = "14px";
          const token = result?.correct === false ? "interaction.state.wrong" : "interaction.state.correct";
          value.style.color = this.theme.resolve(token) ?? "";
          row.appendChild(value);
          if (result?.correct !== undefined) {
            const mark = document.createElement("span");
            mark.textContent = result.correct ? "✓" : "✗";
            mark.style.color = value.style.color;
            row.appendChild(mark);
          }
          panel.appendChild(row);
        }
      }
      if (partial && state.correct !== undefined) {
        const summary = document.createElement("span");
        summary.textContent = `答对 ${state.correctCount}/${state.total}`;
        summary.style.fontSize = "13px";
        summary.style.color =
          this.theme.resolve(
            state.correct ? "interaction.state.correct" : state.correctCount > 0 ? "ui.status.warn" : "interaction.state.wrong"
          ) ?? "";
        panel.appendChild(summary);
      }
      layer.appendChild(panel);
      return;
    }

    const inputs = new Map<string, HTMLInputElement>();
    let activeInput: HTMLInputElement | undefined;
    const submit = document.createElement("button");
    submit.textContent = "提交";
    const update = () => {
      submit.disabled = payload.blanks.some((blank) => (inputs.get(blank.id)?.value.trim().length ?? 0) === 0);
      submit.style.opacity = submit.disabled ? "0.4" : "";
    };
    const rows = payload.blanks.map((blank) => {
      const row = document.createElement("div");
      row.style.display = "flex";
      row.style.alignItems = "center";
      row.style.gap = "6px";
      if (blank.label) {
        const label = document.createElement("span");
        label.textContent = blank.label;
        label.style.fontSize = "13px";
        label.style.color = this.theme.resolve("ui.ink.700") ?? "";
        row.appendChild(label);
      }
      const input = document.createElement("input");
      input.type = blank.input === "number" ? "number" : "text";
      input.style.width = "110px";
      input.style.padding = "4px 8px";
      input.style.borderRadius = "6px";
      input.style.border = `1px solid ${this.theme.resolve("interaction.state.idle") ?? "transparent"}`;
      input.style.background = this.theme.resolve("ui.paper.surface") ?? "";
      input.style.color = this.theme.resolve("ui.ink.900") ?? "";
      input.style.font = "inherit";
      input.addEventListener("focus", () => {
        activeInput = input;
      });
      input.addEventListener("input", update);
      inputs.set(blank.id, input);
      row.appendChild(input);
      if (blank.unit) {
        const unit = document.createElement("span");
        unit.textContent = blank.unit;
        unit.style.fontSize = "14px";
        unit.style.color = this.theme.resolve("ui.ink.700") ?? "";
        row.appendChild(unit);
      }
      panel.appendChild(row);
      return row;
    });

    submit.style.pointerEvents = "auto";
    submit.style.borderRadius = "8px";
    submit.style.padding = "6px 14px";
    submit.style.font = "inherit";
    submit.style.cursor = "pointer";
    submit.style.border = `1px solid ${this.theme.resolve("interaction.state.hover") ?? "transparent"}`;
    submit.style.background = this.theme.resolve("interaction.state.hover") ?? "";
    submit.style.color = this.theme.resolve("ui.paper.surface") ?? "";
    const answer = () => {
      const values = Object.fromEntries([...inputs].map(([id, input]) => [id, input.value.trim()] as const));
      const correct = engine.answerFillBlanks(envelope.id, values);
      if (correct === undefined) return;
      this.render(engine);
      this.options.onFillBlanks?.(envelope.id, values, correct);
    };
    submit.addEventListener("click", (event) => {
      event.stopPropagation();
      answer();
    });
    for (const input of inputs.values()) {
      input.addEventListener("keydown", (event) => {
        if (event.key === "Enter") answer();
      });
    }

    const actions = document.createElement("div");
    actions.style.display = "flex";
    actions.style.gap = "8px";
    const skip = document.createElement("button");
    skip.textContent = "跳过";
    skip.style.pointerEvents = "auto";
    skip.style.borderRadius = "8px";
    skip.style.padding = "6px 12px";
    skip.style.font = "inherit";
    skip.style.cursor = "pointer";
    skip.style.border = `1px solid ${this.theme.resolve("interaction.state.idle") ?? "transparent"}`;
    skip.style.background = this.theme.resolve("ui.paper.surface") ?? "";
    skip.style.color = this.theme.resolve("ui.ink.900") ?? "";
    skip.addEventListener("click", (event) => {
      event.stopPropagation();
      if (!engine.skipFill(envelope.id)) return;
      this.render(engine);
    });
    actions.append(submit, skip);
    panel.appendChild(actions);

    if (payload.blanks.some((blank) => blank.keypad)) {
      const keypad = document.createElement("div");
      keypad.style.display = "flex";
      keypad.style.flexWrap = "wrap";
      keypad.style.gap = "4px";
      const insert = (text: string) => {
        const input = activeInput ?? inputs.values().next().value;
        if (!input) return;
        const start = input.selectionStart ?? input.value.length;
        const end = input.selectionEnd ?? start;
        input.setRangeText(text, start, end, "end");
        input.dispatchEvent(new Event("input", { bubbles: true }));
        input.focus();
      };
      for (const key of ["+", "−", "×", "÷", "=", "<", ">", "(", ")", "^", "√", "π"]) {
        const button = document.createElement("button");
        button.type = "button";
        button.textContent = key;
        button.style.pointerEvents = "auto";
        button.style.minWidth = "28px";
        button.style.padding = "2px 6px";
        button.style.borderRadius = "6px";
        button.style.border = `1px solid ${this.theme.resolve("interaction.state.idle") ?? "transparent"}`;
        button.style.background = this.theme.resolve("ui.paper.surface") ?? "";
        button.style.color = this.theme.resolve("ui.ink.900") ?? "";
        button.style.font = "inherit";
        button.addEventListener("click", (event) => {
          event.stopPropagation();
          insert(key);
        });
        keypad.appendChild(button);
      }
      panel.appendChild(keypad);
    }

    layer.appendChild(panel);
    update();
  }

  /** 自由文字：输入框 / 多行文本框，不判对错。 */
  private renderTextAction(engine: PlaybackEngine, envelope: PlaybackEngine["texts"][number], layer: HTMLElement): void {
    const payload = textPayload(envelope);
    const state = engine.textState(envelope.id);
    if (!payload || !state) return;
    const panel = document.createElement("div");
    panel.style.pointerEvents = "auto";
    panel.style.display = "flex";
    panel.style.flexWrap = "wrap";
    panel.style.alignItems = "center";
    panel.style.gap = "8px";
    panel.style.padding = "8px 12px";
    panel.style.borderRadius = "10px";
    panel.style.background = this.theme.resolve("ui.paper.surface") ?? "";
    panel.style.border = `2px solid ${this.theme.resolve(state.submitted ? "interaction.state.idle" : "interaction.state.idle") ?? "transparent"}`;

    if (payload.label) {
      const label = document.createElement("span");
      label.textContent = payload.label;
      label.style.fontSize = "13px";
      label.style.color = this.theme.resolve("ui.ink.900") ?? "";
      panel.appendChild(label);
    }

    if (state.submitted) {
      const value = document.createElement("span");
      value.textContent = state.value.length > 0 ? state.value : "已跳过";
      value.style.fontSize = "14px";
      value.style.color = this.theme.resolve("ui.ink.700") ?? "";
      panel.appendChild(value);
      layer.appendChild(panel);
      return;
    }

    const input = document.createElement(payload.multiline ? "textarea" : "input") as HTMLInputElement | HTMLTextAreaElement;
    if (payload.multiline) (input as HTMLTextAreaElement).rows = 3;
    input.placeholder = payload.placeholder ?? "";
    if (payload.maxLength !== undefined) input.maxLength = payload.maxLength;
    input.style.width = payload.multiline ? "320px" : "220px";
    input.style.padding = "6px 8px";
    input.style.borderRadius = "6px";
    input.style.border = `1px solid ${this.theme.resolve("interaction.state.idle") ?? "transparent"}`;
    input.style.background = this.theme.resolve("ui.paper.surface") ?? "";
    input.style.color = this.theme.resolve("ui.ink.900") ?? "";
    input.style.font = "inherit";
    input.style.resize = payload.multiline ? "vertical" : "none";

    const submit = document.createElement("button");
    submit.textContent = "提交";
    const valid = () => input.value.trim().length >= (payload.minLength ?? 1);
    submit.disabled = !valid();
    input.addEventListener("input", () => {
      submit.disabled = !valid();
    });
    submit.style.pointerEvents = "auto";
    submit.style.borderRadius = "8px";
    submit.style.padding = "6px 14px";
    submit.style.font = "inherit";
    submit.style.cursor = "pointer";
    submit.style.border = `1px solid ${this.theme.resolve("interaction.state.hover") ?? "transparent"}`;
    submit.style.background = this.theme.resolve("interaction.state.hover") ?? "";
    submit.style.color = this.theme.resolve("ui.paper.surface") ?? "";
    submit.style.opacity = submit.disabled ? "0.4" : "";
    const answer = () => {
      if (!engine.answerText(envelope.id, input.value)) return;
      this.render(engine);
      this.options.onText?.(envelope.id, input.value.trim());
    };
    input.addEventListener("keydown", (event) => {
      if ((event as KeyboardEvent).key === "Enter" && !payload.multiline) answer();
    });
    submit.addEventListener("click", (event) => {
      event.stopPropagation();
      answer();
    });

    const skip = document.createElement("button");
    skip.textContent = "跳过";
    skip.style.pointerEvents = "auto";
    skip.style.borderRadius = "8px";
    skip.style.padding = "6px 12px";
    skip.style.font = "inherit";
    skip.style.cursor = "pointer";
    skip.style.border = `1px solid ${this.theme.resolve("interaction.state.idle") ?? "transparent"}`;
    skip.style.background = this.theme.resolve("ui.paper.surface") ?? "";
    skip.style.color = this.theme.resolve("ui.ink.900") ?? "";
    skip.addEventListener("click", (event) => {
      event.stopPropagation();
      if (!engine.skipText(envelope.id)) return;
      this.render(engine);
    });

    panel.append(input, submit, skip);
    layer.appendChild(panel);
  }

  /** 把单个节点的本帧属性写进 DOM；`node` 缺省表示该节点本帧没有属性（恢复默认）。 */
  private applyNode(id: string, el: HTMLElement, node: NodeFrame | undefined): void {
    // 可见性继承：没有自身不透明度时留空，交给父元素 opacity 继承（公式 term / 示意图部件无需为自己补 show）。
    el.style.opacity = node?.opacity === undefined ? "" : String(node.opacity);

    if (node?.draw !== undefined) applyDraw(el, node.draw);
    // dashOffset（电流/链条）：作用到目标下的所有 path。
    if (node?.dashOffset !== undefined) {
      const dashOffset = String(node.dashOffset);
      el.querySelectorAll("path").forEach((p) => p.setAttribute("stroke-dashoffset", dashOffset));
    }
    // morph：拼好的逐帧 d 直接替换（烘焙，不做运行时形状插值）。
    if (node?.pathD !== undefined) {
      const p = el.querySelector("path");
      if (p) p.setAttribute("d", node.pathD);
    }

    const kind = this.leafKinds.get(id);
    const { highlight: highlightColor, highlightFill, fallbackStroke } = this.colors;

    // highlight：
    // - path 叶子（示意图、压平后的公式 term）：改已有描边 / 填充的颜色，不新增画法；
    // - image 叶子（旧 playable 里的公式 term / 内联 SVG）：改内部 path 的 fill；
    // - 其他（text/rect/ellipse/group）：背景 / 轮廓；underline 对文本用下划线、对其余按 box。
    const hl = node?.highlight;
    if (kind === "image") {
      const color = hl ? highlightColor : "currentColor";
      el.querySelectorAll("path").forEach((p) => p.setAttribute("fill", color));
    } else if (kind === "path") {
      el.querySelectorAll("path").forEach((p) => {
        const baseStroke = p.dataset.stroke ?? fallbackStroke;
        const baseFill = p.dataset.fill ?? "none";
        // 高亮只改「本来就有」的画法颜色。fill-only 图元不能因为高亮多出一圈描边（字形会被加粗）。
        p.setAttribute("stroke", hl && baseStroke !== "none" ? highlightColor : baseStroke);
        p.setAttribute("fill", hl && baseFill !== "none" ? highlightColor : baseFill);
      });
    } else {
      // 底色高亮叠在元素自身的填充之上（CSS 多层背景，颜色只能是最后一层）。
      const base = this.baseBackgrounds.get(id) ?? "";
      el.style.background = hl === "fill" ? (base ? `linear-gradient(${highlightFill}, ${highlightFill}), ${base}` : highlightFill) : base;
      // underline：文本用下划线（不覆盖文字自身的分隔线 border）；没有文本基线的矩形 / 椭圆按 box 处理。
      const boxLike = hl === "box" || (hl === "underline" && kind !== "text");
      el.style.outline = boxLike ? `2px solid ${highlightColor}` : "";
      if (kind === "text") {
        el.style.textDecoration = hl === "underline" ? "underline" : "";
        el.style.textDecorationColor = hl === "underline" ? highlightColor : "";
        el.style.textDecorationThickness = hl === "underline" ? "2px" : "";
      }
    }
  }
}

/** 两帧的节点属性是否等价（字段都是原始值，直接比）。 */
function sameNodeFrame(a: NodeFrame | undefined, b: NodeFrame | undefined): boolean {
  if (!a || !b) return a === b;
  return a.opacity === b.opacity && a.draw === b.draw && a.dashOffset === b.dashOffset && a.pathD === b.pathD && a.highlight === b.highlight;
}
