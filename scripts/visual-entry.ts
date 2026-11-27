/**
 * 浏览器端渲染入口（被 esbuild 打包成 IIFE，供截图回归加载）。
 */
import { THEME_PRESETS, WebRenderer } from "@aniany/renderer-web";
import { PlaybackEngine } from "@aniany/runtime";

type VisualAction =
  | { kind: "answer"; interactionId: string; options: string[] }
  | { kind: "parameter"; name: string; value: number }
  | { kind: "fill"; interactionId: string; value: string }
  | { kind: "fill-blanks"; interactionId: string; values: Record<string, string> }
  | { kind: "text"; interactionId: string; value: string }
  | { kind: "match"; interactionId: string; assignments: Record<string, string> }
  | { kind: "drag"; interactionId: string; assignments: Record<string, string> };

declare global {
  var renderAniAny: (playableJson: string, options?: { at?: number; theme?: string; actions?: VisualAction[] }) => { duration: number };
}

globalThis.renderAniAny = (playableJson: string, options = {}) => {
  const engine = new PlaybackEngine(playableJson);
  const container = document.getElementById("stage")!;
  const renderer = new WebRenderer(container, options.theme ? THEME_PRESETS[options.theme] : undefined);
  renderer.mount(engine);
  // 缺省取时间轴 60% 处截图：早/末帧可能正处于淡入/换幕（opacity=0）。
  engine.seek(options.at ?? engine.duration * 0.6);
  for (const action of options.actions ?? []) {
    if (action.kind === "answer") engine.answerChoice(action.interactionId, action.options);
    else if (action.kind === "parameter") engine.setParameter(action.name, action.value);
    else if (action.kind === "fill") engine.answerFill(action.interactionId, action.value);
    else if (action.kind === "fill-blanks") engine.answerFillBlanks(action.interactionId, action.values);
    else if (action.kind === "text") engine.answerText(action.interactionId, action.value);
    else if (action.kind === "match") engine.answerMatch(action.interactionId, action.assignments);
    else if (action.kind === "drag") engine.answerDrag(action.interactionId, action.assignments);
  }
  renderer.render(engine);
  return { duration: engine.duration };
};
