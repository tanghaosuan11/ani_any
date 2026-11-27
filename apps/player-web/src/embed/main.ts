import { WebRenderer } from "@aniany/renderer-web";
import { PlaybackEngine } from "@aniany/runtime";

/** 内嵌播放器：把 `playable` 画成 DOM，状态回报给宿主；控件全在 RN，这里不引字体/CSS。 */

interface LoadOptions {
  autoPlay?: boolean;
  loop?: boolean;
  initialTime?: number;
}

type Command =
  | ({ type: "load"; playable: string } & LoadOptions)
  | { type: "play" }
  | { type: "pause" }
  | { type: "seek"; time: number }
  | { type: "paused"; value: boolean }
  | { type: "loop"; value: boolean };

const stage = document.getElementById("stage") as HTMLDivElement;
const view = { width: 1920, height: 1080 };

let engine: PlaybackEngine | null = null;
let renderer: WebRenderer | null = null;
/** 用户的播放意图（不是"这一帧有没有在推进"）：宿主的 paused 闸门不改变它。 */
let playing = false;
/** 宿主闸门（切 tab / 划出视野）：暂停推进，但保留播放意图。 */
let gate = false;
let loop = false;
let dirty = true;
let decodeMs = 0;
let nodeCount = 0;
let narrationCount = 0;

let lastTick = 0;
let frames = 0;
let since = performance.now();
let fps = 0;
let renderMs = 0;

function post(message: unknown): void {
  const bridge = (window as unknown as { ReactNativeWebView?: { postMessage(data: string): void } }).ReactNativeWebView;
  bridge?.postMessage(JSON.stringify(message));
}

/** playable 的视口（课件都是 1920×1080）等比缩放居中。 */
function fit(): void {
  const scale = Math.min(window.innerWidth / view.width, window.innerHeight / view.height);
  const x = (window.innerWidth - view.width * scale) / 2;
  const y = (window.innerHeight - view.height * scale) / 2;
  stage.style.transform = `translate(${x}px, ${y}px) scale(${scale})`;
}

function countNodes(root: unknown): number {
  const node = root as { children?: unknown[]; child?: unknown } | undefined;
  if (!node || typeof node !== "object") return 0;
  let total = 1;
  for (const child of node.children ?? []) total += countNodes(child);
  if (node.child) total += countNodes(node.child);
  return total;
}

function render(): void {
  if (!engine || !renderer) return;
  const started = performance.now();
  renderer.render(engine);
  const cost = performance.now() - started;
  renderMs = renderMs === 0 ? cost : renderMs * 0.8 + cost * 0.2;
  dirty = false;
}

function load(playable: string, options: LoadOptions): void {
  const started = performance.now();
  const instance = new PlaybackEngine(playable);
  const decode = performance.now() - started;

  engine = instance;
  decodeMs = Math.round(decode);
  nodeCount = countNodes(instance.scene) + countNodes(instance.ui);
  narrationCount = instance.document.timeline.filter((entry) => entry.kind === "narration").length;
  loop = options.loop ?? false;

  view.width = instance.viewport?.width ?? view.width;
  view.height = instance.viewport?.height ?? view.height;
  stage.style.width = `${view.width}px`;
  stage.style.height = `${view.height}px`;
  stage.replaceChildren();

  renderer = new WebRenderer(stage, undefined, {
    onInteraction: (id, revealed) => {
      post({ type: "interaction", id, revealed });
      dirty = true;
    },
  });
  renderer.mount(instance);
  instance.seek(options.initialTime ?? 0);
  playing = options.autoPlay ?? false;
  lastTick = performance.now();
  fit();
  render();
  post({
    type: "loaded",
    duration: instance.duration,
    decodeMs,
    loadMs: Math.round(performance.now() - started),
    nodes: nodeCount,
    narrations: narrationCount,
    viewport: view,
  });
}

function setPlaying(value: boolean): void {
  if (playing === value) return;
  playing = value;
  lastTick = performance.now();
  post({ type: "playing", playing });
}

function handle(command: Command): void {
  switch (command.type) {
    case "load":
      load(command.playable, command);
      return;
    case "play":
      if (engine && engine.position >= engine.duration) engine.seek(0);
      setPlaying(true);
      dirty = true;
      return;
    case "pause":
      setPlaying(false);
      return;
    case "seek":
      if (!engine) return;
      engine.seek(command.time);
      dirty = true;
      render();
      return;
    case "paused":
      gate = command.value;
      lastTick = performance.now();
      return;
    case "loop":
      loop = command.value;
      return;
  }
}

/** RN 的 postMessage 在 Android 上派发到 document，iOS 上派发到 window，两边都要听。 */
function receive(data: unknown): void {
  if (typeof data !== "string") return;
  let command: Command;
  try {
    command = JSON.parse(data) as Command;
  } catch {
    return;
  }
  handle(command);
}

document.addEventListener("message", (event) => receive((event as MessageEvent).data));
window.addEventListener("message", (event) => receive(event.data));

function frame(now: number): void {
  requestAnimationFrame(frame);

  frames++;
  if (now - since >= 500) {
    fps = Math.round((frames * 1000) / (now - since));
    frames = 0;
    since = now;
  }

  if (!engine) return;
  const dt = now - lastTick;
  lastTick = now;

  if (playing && !gate) {
    engine.tick(dt);
    if (engine.position >= engine.duration) {
      if (loop) {
        engine.seek(0);
      } else {
        setPlaying(false);
        post({ type: "ended" });
      }
    }
    dirty = true;
  }
  if (dirty) render();
}

// 状态回报：别按帧发（120Hz 的 postMessage 很贵），HUD 5Hz 足够。
setInterval(() => {
  if (!engine) return;
  post({
    type: "state",
    time: engine.position,
    duration: engine.duration,
    playing,
    fps,
    renderMs: Math.round(renderMs * 100) / 100,
  });
}, 200);

window.addEventListener("resize", () => {
  fit();
  dirty = true;
});

// 调试/自动化入口（真机排查和 headless 验证都用它）。
(window as unknown as { __aniany?: unknown }).__aniany = {
  probe: () => ({
    time: engine?.position ?? 0,
    duration: engine?.duration ?? 0,
    playing,
    fps,
    renderMs,
    elements: stage.querySelectorAll("*").length,
    nodes: nodeCount,
  }),
  handle,
};

requestAnimationFrame(frame);

/** 构建时写进 HTML 的版本号（宿主 HUD 显示，用来发现"包里是旧 embed"）。 */
const embedVersion = document.querySelector('meta[name="aniany-embed"]')?.getAttribute("content") ?? "";
post({ type: "ready", version: embedVersion });
