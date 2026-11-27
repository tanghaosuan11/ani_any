import type { KernelNode } from "@aniany/contracts";
import { PlaybackEngine } from "@aniany/runtime";
import { WebRenderer } from "@aniany/renderer-web";
import { zoomView } from "./lib/viewport";

export interface Beat {
  key: string;
  at: number;
}

/** 一次交互提交的结果（选择题/填空/配对/拖拽等）。 */
export interface InteractionResult {
  id: string;
  kind: "choice" | "fill" | "fillBlanks" | "text" | "match" | "drag";
  /** 提交时的播放时刻（ms）。 */
  at: number;
  correct?: boolean;
  detail?: string;
}

/** 播放器 → React 的状态推送；每帧重复推送相同值由 setState 的 bail-out 吸收。 */
export interface PlayerSink {
  setPlaying(playing: boolean): void;
  setClock(text: string): void;
  setScrub(value: number): void;
  setScrubMax(max: number): void;
  setBeats(beats: Beat[]): void;
  setBeatValue(value: string): void;
  setInteractions?(events: InteractionResult[]): void;
  setZoom?(zoom: number): void;
}

export function formatClock(ms: number): string {
  const total = Math.max(0, Math.floor(ms / 1000));
  return `${Math.floor(total / 60)}:${String(total % 60).padStart(2, "0")}`;
}

/**
 * Debugger 的播放器：负责 compile 阶段的播放/拖动/按拍跳转。
 *
 * 复用 runtime 的 PlaybackEngine 与 renderer-web 的 WebRenderer，与 player-web 的外壳解耦。
 */
export class DebuggerPlayer {
  private engine: PlaybackEngine | undefined;
  private renderer: WebRenderer | undefined;
  private playing = false;
  private rate = 1;
  private scrubbing = false;
  private beats: Beat[] = [];
  private destroyed = false;
  private raf = 0;
  private last = performance.now();
  private observer: ResizeObserver | undefined;
  private readonly frameListeners = new Set<(engine: PlaybackEngine) => void>();
  private readonly destroyListeners = new Set<() => void>();
  private baseScale = 1;
  private baseOffset = { x: 0, y: 0 };
  private zoom = 1;
  private pan = { x: 0, y: 0 };
  private panning: { x: number; y: number } | undefined;
  private playable: string | undefined;
  private readonly log: InteractionResult[] = [];

  constructor(
    private readonly wrap: HTMLElement,
    private readonly stage: HTMLElement,
    private readonly sink: PlayerSink
  ) {
    this.observer = new ResizeObserver(() => this.fit());
    this.observer.observe(this.wrap);
    document.addEventListener("keydown", this.onKey);
    this.wrap.addEventListener("wheel", this.onWheel, { passive: false });
    this.wrap.addEventListener("pointerdown", this.onPanStart);
    this.wrap.addEventListener("pointermove", this.onPanMove);
    this.wrap.addEventListener("pointerup", this.onPanEnd);
    this.wrap.addEventListener("pointercancel", this.onPanEnd);
    this.wrap.addEventListener("auxclick", this.onAuxClick);
    this.raf = requestAnimationFrame(this.frame);
  }

  get nodes(): KernelNode[] {
    return this.engine?.nodes ?? [];
  }

  get currentEngine(): PlaybackEngine | undefined {
    return this.engine;
  }

  /** 交互提交日志（最旧 → 最新），供交互面板与反馈条共用。 */
  get interactions(): readonly InteractionResult[] {
    return this.log;
  }

  onFrame(listener: (engine: PlaybackEngine) => void): void {
    this.frameListeners.add(listener);
  }

  load(playable: string): void {
    this.playable = playable;
    this.playing = false;
    this.stage.replaceChildren();
    this.clearLog();
    this.engine = new PlaybackEngine(playable);
    this.renderer = new WebRenderer(this.stage, undefined, {
      onChoice: (id, selected, correct) => {
        this.refresh();
        this.emit({ id, kind: "choice", correct, detail: selected.join(" / ") });
      },
      onFill: (id, value, correct) => {
        this.refresh();
        this.emit({ id, kind: "fill", correct, detail: value });
      },
      onFillBlanks: (id, values, correct) => {
        this.refresh();
        this.emit({
          id,
          kind: "fillBlanks",
          correct,
          detail: Object.entries(values)
            .map(([blank, value]) => `${blank}=${value}`)
            .join("，"),
        });
      },
      onText: (id, value) => {
        this.refresh();
        this.emit({ id, kind: "text", detail: value });
      },
      onMatch: (id, assignments, correct) => {
        this.refresh();
        this.emit({
          id,
          kind: "match",
          correct,
          detail: Object.entries(assignments)
            .map(([item, target]) => `${item}→${target}`)
            .join("，"),
        });
      },
      onDrag: (id, assignments, correct) => {
        this.refresh();
        this.emit({
          id,
          kind: "drag",
          correct,
          detail: Object.entries(assignments)
            .map(([item, target]) => `${item}→${target}`)
            .join("，"),
        });
      },
    });
    this.renderer.mount(this.engine);
    this.engine.seek(0);
    this.renderer.render(this.engine);
    this.sink.setScrubMax(Math.max(1, Math.round(this.engine.duration)));
    this.sink.setScrub(0);
    this.buildBeats();
    this.zoom = 1;
    this.pan = { x: 0, y: 0 };
    this.sink.setZoom?.(1);
    this.fit();
    this.update();
  }

  /** 重置交互状态：runtime 没有单点重置，用同一份 playable 重建引擎后退回原时刻。 */
  resetInteractions(): void {
    if (!this.playable) return;
    const time = this.engine?.state().time ?? 0;
    this.load(this.playable);
    this.seekTo(Math.min(time, this.engine?.duration ?? time));
  }

  private emit(event: Omit<InteractionResult, "at">): void {
    this.log.push({ ...event, at: Math.round(this.engine?.state().time ?? 0) });
    if (this.log.length > 20) this.log.shift();
    this.sink.setInteractions?.([...this.log]);
  }

  private clearLog(): void {
    this.log.length = 0;
    this.sink.setInteractions?.([]);
  }

  destroy(): void {
    this.destroyed = true;
    document.removeEventListener("keydown", this.onKey);
    this.wrap.removeEventListener("wheel", this.onWheel);
    this.wrap.removeEventListener("pointerdown", this.onPanStart);
    this.wrap.removeEventListener("pointermove", this.onPanMove);
    this.wrap.removeEventListener("pointerup", this.onPanEnd);
    this.wrap.removeEventListener("pointercancel", this.onPanEnd);
    this.wrap.removeEventListener("auxclick", this.onAuxClick);
    for (const listener of this.destroyListeners) listener();
    this.destroyListeners.clear();
    cancelAnimationFrame(this.raf);
    this.observer?.disconnect();
    this.frameListeners.clear();
  }

  private frame = (now: number): void => {
    if (this.destroyed) return;
    const delta = now - this.last;
    this.last = now;
    // 暂停时不重绘：renderer 的交互控件（输入框/提交按钮）是每帧重建的，
    // 暂停时继续 render 会把用户的输入清空。交互后的画面由 refresh() 负责。
    if (this.playing && this.engine) {
      this.engine.tick(delta * this.rate);
      if (this.engine.state().time >= this.engine.duration) this.setPlaying(false);
      if (this.renderer) this.renderer.render(this.engine);
      for (const listener of this.frameListeners) listener(this.engine);
    }
    this.update();
    this.raf = requestAnimationFrame(this.frame);
  };

  /** 暂停时交互（点击/提交）后的重绘：画布 + overlay 一起刷新。 */
  refresh(): void {
    if (this.engine && this.renderer) {
      this.renderer.render(this.engine);
      for (const listener of this.frameListeners) listener(this.engine);
    }
    this.update();
  }

  /** 播放器快捷键：`,`/`.` 逐帧，`[`/`]` 上下拍，空格播放/暂停；输入框里不拦。 */
  private onKey = (event: KeyboardEvent): void => {
    const target = event.target as HTMLElement | null;
    if (target && /^(INPUT|SELECT|TEXTAREA)$/.test(target.tagName)) return;
    if (!this.engine) return;
    const time = this.engine.state().time;
    if (event.key === ",") this.seekTo(time - 16);
    else if (event.key === ".") this.seekTo(time + 16);
    else if (event.key === "[") this.stepBeat(-1);
    else if (event.key === "]") this.stepBeat(1);
    else if (event.key === " ") this.toggle();
    else return;
    event.preventDefault();
  };

  toggle(): void {
    if (!this.engine) return;
    if (!this.playing && this.engine.state().time >= this.engine.duration - 1) this.seekTo(0);
    this.setPlaying(!this.playing);
  }

  private setPlaying(next: boolean): void {
    this.playing = next;
    this.sink.setPlaying(next);
  }

  setRate(rate: number): void {
    this.rate = rate || 1;
  }

  /** 缩放画布；给坐标时以该点（相对 wrap）为锚点。 */
  zoomAt(factor: number, clientX?: number, clientY?: number): void {
    let anchor: { x: number; y: number } | undefined;
    if (clientX !== undefined && clientY !== undefined) {
      const rect = this.wrap.getBoundingClientRect();
      anchor = { x: clientX - rect.left, y: clientY - rect.top };
    }
    const next = zoomView({
      zoom: this.zoom,
      pan: this.pan,
      baseOffset: this.baseOffset,
      factor,
      ...(anchor ? { anchor } : {}),
    });
    this.zoom = next.zoom;
    this.pan = next.pan;
    this.applyView();
    this.sink.setZoom?.(this.zoom);
  }

  /** 回到「适应画布」的初始视图。 */
  resetView(): void {
    this.zoom = 1;
    this.pan = { x: 0, y: 0 };
    this.applyView();
    this.sink.setZoom?.(1);
  }

  private onWheel = (event: WheelEvent): void => {
    if (!event.ctrlKey && !event.metaKey) return;
    event.preventDefault();
    this.zoomAt(event.deltaY < 0 ? 1.1 : 1 / 1.1, event.clientX, event.clientY);
  };

  private onAuxClick = (event: MouseEvent): void => {
    if (event.button === 1) event.preventDefault();
  };

  private onPanStart = (event: PointerEvent): void => {
    const middle = event.button === 1;
    const altLeft = event.button === 0 && event.altKey;
    if (!middle && !altLeft) return;
    event.preventDefault();
    this.panning = { x: event.clientX, y: event.clientY };
    this.wrap.setPointerCapture(event.pointerId);
  };

  private onPanMove = (event: PointerEvent): void => {
    if (!this.panning) return;
    this.panBy(event.clientX - this.panning.x, event.clientY - this.panning.y);
    this.panning = { x: event.clientX, y: event.clientY };
  };

  private onPanEnd = (event: PointerEvent): void => {
    if (!this.panning) return;
    this.panning = undefined;
    if (this.wrap.hasPointerCapture(event.pointerId)) this.wrap.releasePointerCapture(event.pointerId);
  };

  private panBy(dx: number, dy: number): void {
    this.pan = { x: this.pan.x + dx, y: this.pan.y + dy };
    this.applyView();
  }

  /** 拖动进度条期间不回写 `setScrub`，否则播放时钟会把手柄拽回去。 */
  beginScrub(): void {
    this.scrubbing = true;
  }

  endScrub(): void {
    this.scrubbing = false;
  }

  seekTo(time: number): void {
    if (!this.engine) return;
    this.engine.seek(time);
    this.renderer?.render(this.engine);
    this.update();
  }

  stepBeat(delta: number): void {
    if (!this.engine || this.beats.length === 0) return;
    const time = this.engine.state().time;
    let index = 0;
    for (let i = 0; i < this.beats.length; i++) {
      if ((this.beats[i]?.at ?? 0) <= time) index = i;
    }
    const target = this.beats[Math.max(0, Math.min(this.beats.length - 1, index + delta))];
    if (target) this.seekTo(target.at);
  }

  private buildBeats(): void {
    if (!this.engine) return;
    const byKey = new Map<string, number>();
    for (const entry of this.engine.document.timeline) {
      if (!("sceneId" in entry) || !("beatId" in entry) || !("at" in entry)) continue;
      const key = `${entry.sceneId}/${entry.beatId}`;
      const previous = byKey.get(key);
      if (previous === undefined || entry.at < previous) byKey.set(key, entry.at);
    }
    this.beats = [...byKey.entries()].map(([key, at]) => ({ key, at })).sort((a, b) => a.at - b.at);
    this.sink.setBeats(this.beats);
  }

  private applyView(): void {
    if (!this.engine) return;
    this.stage.style.transform = `translate(${this.baseOffset.x + this.pan.x}px, ${this.baseOffset.y + this.pan.y}px) scale(${this.baseScale * this.zoom})`;
  }

  private update(): void {
    if (!this.engine) return;
    const time = this.engine.state().time;
    if (!this.scrubbing) this.sink.setScrub(Math.round(time));
    this.sink.setClock(`${formatClock(time)} / ${formatClock(this.engine.duration)}`);
    let current: Beat | undefined;
    for (const beat of this.beats) if (beat.at <= time) current = beat;
    if (current) this.sink.setBeatValue(String(current.at));
  }

  private fit(): void {
    if (!this.engine) return;
    const base = this.engine.viewport ?? { width: 1920, height: 1080 };
    const host = this.stage.parentElement ?? this.wrap;
    const width = host.clientWidth;
    const height = host.clientHeight;
    if (width <= 0 || height <= 0) return;
    this.baseScale = Math.min(width / base.width, height / base.height);
    this.baseOffset = { x: (width - base.width * this.baseScale) / 2, y: (height - base.height * this.baseScale) / 2 };
    this.stage.style.width = `${base.width}px`;
    this.stage.style.height = `${base.height}px`;
    this.stage.style.transformOrigin = "0 0";
    this.applyView();
  }
}
