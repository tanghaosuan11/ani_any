import { WebRenderer, unsupportedFeatures, type Theme } from "@aniany/renderer-web";
import { PlaybackEngine } from "@aniany/runtime";
import { activeChapterIndex, deriveChapters, mapTimeAcrossVersions, type Chapter } from "./chapters";
import { LESSON_AUDIO, type LessonAudioClip } from "./lesson-audio";

/** 播放器用到的页面元素（由页面提供，播放器只操作这些元素）。 */
export interface PlayerElements {
  stage: HTMLElement;
  stageFrame: HTMLElement;
  theatre: HTMLElement;
  transport: HTMLElement;
  scrubWrap: HTMLElement;
  playBtn: HTMLButtonElement;
  scrub: HTMLInputElement;
  scrubProgress: HTMLElement;
  ticks: HTMLElement;
  chapterLabels: HTMLElement;
  clock: HTMLElement;
  prevBtn: HTMLButtonElement;
  nextBtn: HTMLButtonElement;
  rateSelect: HTMLSelectElement;
  fullscreenBtn: HTMLButtonElement;
  /** 播放端能力不足的提示条（随当前课程显示，换课程时重新判断）。 */
  compatNotice: HTMLElement;
  compatText: HTMLElement;
  compatClose: HTMLButtonElement;
}

export interface PlayerOptions {
  /** 覆盖课程自带的主题（试看用）。 */
  theme?: Theme;
  /** 点开界面层内容（如回看卡片）时是否暂停。 */
  pauseOnReveal: () => boolean;
}

/** 全屏时不操作多久（且在播放）隐藏控制栏。 */
const CONTROLS_IDLE_MS = 3000;
/** 非全屏时控制栏高度 + 间距（从可用高度里扣掉）。 */
const TRANSPORT_SPACE = 36 + 8;

export function formatClock(ms: number): string {
  const total = Math.max(0, Math.floor(ms / 1000));
  return `${Math.floor(total / 60)}:${String(total % 60).padStart(2, "0")}`;
}

/**
 * 播放器：独占播放状态（引擎、渲染器、播放 / 倍速 / 章节 / 拖动 / 全屏），对外只暴露操作方法。
 * 舞台按 1920×1080 编译，外层按可用空间等比缩放；交互：播放 / 暂停、逐幕跳转、章节刻度与标签、拖动、倍速、全屏。
 * 页面的其它部分（案例列表、AI 生成、历史面板）只通过这些方法驱动播放，不直接碰引擎。
 */
export class Player {
  private engine: PlaybackEngine;
  private renderer: WebRenderer;
  private playing = false;
  private rate = 1;
  private chapters: Chapter[] = [];
  private scrubbing = false;
  private resumeAfterScrub = false;
  private fullscreen = false;
  private hideControlsTimer: number | undefined;
  private last = performance.now();
  /** 整节课一条音轨：src 只设一次，跟着播放头走。 */
  private readonly audio = new Audio();
  private lessonAudio: LessonAudioClip | undefined;

  constructor(
    private readonly el: PlayerElements,
    initialPlayable: string,
    private readonly options: PlayerOptions
  ) {
    this.engine = new PlaybackEngine(initialPlayable);
    this.renderer = this.createRenderer();
    this.audio.preload = "auto";
    this.audio.preservesPitch = true;
    this.bindEvents();
    this.load(initialPlayable);
  }

  /** 换一节课：重建引擎与渲染器、章节与进度条，从头开始（暂停）。 */
  load(playable: string, audioUrl?: string): void {
    this.setPlaying(false);
    this.engine = new PlaybackEngine(playable);
    this.renderer = this.createRenderer();
    this.renderer.mount(this.engine);
    this.audio.pause();
    this.lessonAudio = audioUrl ? { url: audioUrl, durationMs: 0 } : LESSON_AUDIO[this.engine.document.documentId];
    if (this.lessonAudio) {
      this.audio.src = this.lessonAudio.url;
    } else {
      // 只 removeAttribute 会保留已加载的 currentSrc，后续 play() 会继续播上一节。
      this.audio.removeAttribute("src");
      this.audio.load();
    }
    this.showCompatNotice(unsupportedFeatures(this.engine.document));
    this.chapters = deriveChapters(this.engine);
    this.buildChapterUI();
    this.el.scrub.max = String(Math.max(1, Math.round(this.engine.duration)));
    this.el.scrub.value = "0";
    this.engine.seek(0);
    this.renderer.render(this.engine);
    this.updateUI();
    this.fitStage();
  }

  /**
   * 换成同一节课的新版本（如先播后补补上了增强内容）：停在同一分镜的同样进度、保持播放状态，不从头开始。
   * 播放器不关心两个版本差在哪，只按分镜对位（见 mapTimeAcrossVersions）。
   */
  replace(playable: string, audioUrl?: string): void {
    const previous = this.engine;
    const time = previous.state().time;
    const wasPlaying = this.playing;
    this.load(playable, audioUrl);
    this.seek(mapTimeAcrossVersions(previous, this.engine, time));
    if (wasPlaying) this.setPlaying(true);
  }

  /** 语音在后台补好后挂上来；不重建课程，只换音源并对齐播放头。 */
  setAudio(url: string | undefined): void {
    const next = url ? { url, durationMs: 0 } : LESSON_AUDIO[this.engine.document.documentId];
    if (next?.url === this.lessonAudio?.url) return;
    this.lessonAudio = next;
    this.audio.pause();
    if (!next) {
      this.audio.removeAttribute("src");
      this.audio.load();
      return;
    }
    this.audio.src = next.url;
    const sync = (): void => {
      if (this.lessonAudio?.url !== next.url) return;
      try {
        this.audio.currentTime = this.engine.state().time / 1000;
      } catch {
        // 元数据还没到；loadedmetadata 会再试。
      }
    };
    if (this.audio.readyState >= 1) sync();
    else this.audio.addEventListener("loadedmetadata", sync, { once: true });
    if (this.playing) void this.audio.play().catch(() => undefined);
  }

  setPlaying(next: boolean): void {
    if (next && this.engine.state().time >= this.engine.duration - 1) this.engine.seek(0);
    this.playing = next;
    this.el.playBtn.textContent = this.playing ? "❚❚" : "▶";
    this.el.playBtn.classList.toggle("playing", this.playing);
    this.showControls();
    this.syncAudio();
    // 在点击手势里 play()，浏览器才允许出声；没有音轨时不能碰 play()。
    if (next && this.lessonAudio) void this.audio.play().catch(() => undefined);
    else if (!next) this.audio.pause();
  }

  seek(time: number): void {
    this.engine.seek(time);
    this.renderer.render(this.engine);
    this.updateUI();
    this.syncAudio();
    if (this.lessonAudio) this.audio.currentTime = this.engine.state().time / 1000;
  }

  stepChapter(delta: number): void {
    const index = activeChapterIndex(this.chapters, this.engine.state().time);
    const target = this.chapters[index + delta];
    if (target) this.seek(target.at);
  }

  setRate(rate: number): void {
    this.rate = rate;
    this.audio.playbackRate = rate;
  }

  /**
   * 全屏：能用系统全屏就用，并尝试锁定横屏（安卓 Chrome 支持）；
   * 不支持的环境（iPhone Safari、微信内置浏览器对普通元素不开放全屏）退回页面内全屏，效果由 fitStage 保证。
   */
  async setFullscreen(next: boolean): Promise<void> {
    this.fullscreen = next;
    document.body.classList.toggle("is-fullscreen", next);
    this.el.fullscreenBtn.textContent = next ? "✕" : "⛶";
    this.el.fullscreenBtn.title = next ? "退出全屏（F）" : "全屏（横屏观看，F）";
    if (next) {
      try {
        await document.documentElement.requestFullscreen?.();
        await (screen.orientation as ScreenOrientation & { lock?: (o: string) => Promise<void> }).lock?.("landscape");
      } catch {
        // 系统全屏或锁屏不可用：页面内全屏照样可看。
      }
    } else if (document.fullscreenElement) {
      await document.exitFullscreen().catch(() => undefined);
    }
    this.fitStage();
    this.showControls();
  }

  /** 开始逐帧推进与绘制。 */
  start(): void {
    requestAnimationFrame(() => this.fitStage());
    requestAnimationFrame((now) => this.frame(now));
  }

  /* ---- 内部 ---- */

  private createRenderer(): WebRenderer {
    return new WebRenderer(this.el.stage, this.options.theme, {
      onInteraction: (_id, revealed) => {
        if (revealed && this.options.pauseOnReveal()) this.setPlaying(false);
      },
    });
  }

  /** 能力不足提示：照常播放（画面可能退化），在舞台角落持续提示，直到关闭或换课程。 */
  private showCompatNotice(missing: string[]): void {
    this.el.compatNotice.hidden = missing.length === 0;
    this.el.compatText.textContent =
      missing.length > 0 ? `这节课用到了播放器不支持的特性（${missing.join("、")}），画面可能不完整，请更新播放器` : "";
  }

  /** 音轨与播放头对齐：暂停跟随播放状态，漂移超过 200ms 纠一次。 */
  private syncAudio(): void {
    if (!this.lessonAudio) {
      this.audio.pause();
      return;
    }
    if (!this.playing) {
      this.audio.pause();
      return;
    }
    if (this.audio.paused) void this.audio.play().catch(() => undefined);
    const target = this.engine.state().time / 1000;
    if (Math.abs(this.audio.currentTime - target) > 0.2) this.audio.currentTime = target;
  }

  private frame(now: number): void {
    const dt = now - this.last;
    this.last = now;
    if (this.playing) {
      this.engine.tick(dt * this.rate);
      if (this.engine.state().time >= this.engine.duration) this.setPlaying(false);
    }
    this.renderer.render(this.engine);
    if (!this.scrubbing) this.updateUI();
    this.syncAudio();
    requestAnimationFrame((t) => this.frame(t));
  }

  /** 舞台显示宽度 → 外框、控制栏与 1920×1080 内部舞台的缩放。 */
  private applyStageWidth(width: number): void {
    this.el.stageFrame.style.width = `${width}px`;
    this.el.transport.style.width = `${width}px`;
    this.el.stage.style.transform = `scale(${width / 1920})`;
  }

  /**
   * 1920×1080 内部舞台等比缩放到可用空间。
   * 全屏时铺满视口；手机竖着拿时把整个放映区转 90°，按长边铺满（与横屏看视频一致，不另做竖屏版式）。
   */
  private fitStage(): void {
    const { theatre } = this.el;
    if (this.fullscreen) {
      const vw = window.innerWidth;
      const vh = window.innerHeight;
      const rotate = vh > vw;
      const w = rotate ? vh : vw;
      const h = rotate ? vw : vh;
      theatre.style.width = `${w}px`;
      theatre.style.height = `${h}px`;
      theatre.style.transform = rotate ? `translateX(${vw}px) rotate(90deg)` : "";
      this.applyStageWidth(Math.max(0, Math.min(w, (h * 16) / 9)));
      return;
    }
    theatre.style.width = "";
    theatre.style.height = "";
    theatre.style.transform = "";
    const availableWidth = theatre.clientWidth;
    const availableHeight = theatre.clientHeight - TRANSPORT_SPACE;
    this.applyStageWidth(Math.max(0, Math.min(availableWidth, (availableHeight * 16) / 9)));
  }

  /** 全屏时不操作一段时间（且在播放）就隐藏控制栏；任何操作重新显示。 */
  private showControls(): void {
    document.body.classList.remove("controls-hidden");
    window.clearTimeout(this.hideControlsTimer);
    if (this.fullscreen && this.playing) {
      this.hideControlsTimer = window.setTimeout(() => document.body.classList.add("controls-hidden"), CONTROLS_IDLE_MS);
    }
  }

  private buildChapterUI(): void {
    const { ticks, chapterLabels } = this.el;
    ticks.replaceChildren();
    chapterLabels.replaceChildren();
    const duration = Math.max(1, this.engine.duration);

    this.chapters.forEach((chapter, i) => {
      const percent = Math.max(0.01, ((chapter.end - chapter.at) / duration) * 100);
      const segment = document.createElement("span");
      segment.className = "chapter";
      segment.dataset.scene = chapter.sceneId;
      segment.style.width = `${percent}%`;
      segment.title = chapter.label;
      ticks.appendChild(segment);

      const label = document.createElement("button");
      label.type = "button";
      label.className = "chapter-label";
      label.textContent = chapter.label;
      label.title = chapter.label;
      label.style.width = `${percent}%`;
      label.addEventListener("click", (event) => {
        event.preventDefault();
        event.stopPropagation();
        this.seek(chapter.at);
      });
      chapterLabels.appendChild(label);

      if (i > 0) {
        const divider = document.createElement("span");
        divider.className = "chapter-divider";
        divider.style.left = `${(chapter.at / duration) * 100}%`;
        ticks.appendChild(divider);
      }
    });
  }

  private updateUI(): void {
    const { scrub, scrubProgress, clock, ticks, prevBtn, nextBtn } = this.el;
    const time = this.engine.state().time;
    const duration = Math.max(1, this.engine.duration);
    scrub.value = String(Math.round(time));
    scrubProgress.style.width = `${Math.min(100, (time / duration) * 100)}%`;
    clock.textContent = `${formatClock(time)} / ${formatClock(duration)}`;
    scrub.setAttribute("aria-valuetext", `${formatClock(time)} / ${formatClock(duration)}`);

    const index = activeChapterIndex(this.chapters, time);
    ticks.querySelectorAll<HTMLElement>(".chapter").forEach((tick, i) => {
      tick.classList.toggle("active", i === index);
    });
    prevBtn.disabled = index <= 0;
    nextBtn.disabled = index >= this.chapters.length - 1;
  }

  private endScrub(): void {
    if (!this.scrubbing) return;
    this.scrubbing = false;
    if (this.resumeAfterScrub) this.setPlaying(true);
    this.resumeAfterScrub = false;
  }

  private bindEvents(): void {
    const el = this.el;
    el.playBtn.onclick = () => this.setPlaying(!this.playing);
    el.prevBtn.onclick = () => this.stepChapter(-1);
    el.nextBtn.onclick = () => this.stepChapter(1);
    el.rateSelect.onchange = () => this.setRate(Number(el.rateSelect.value) || 1);
    el.compatClose.onclick = () => {
      el.compatNotice.hidden = true;
    };

    el.scrubWrap.addEventListener("pointerenter", () => el.scrubWrap.classList.add("show-chapters"));
    el.scrubWrap.addEventListener("pointerleave", () => el.scrubWrap.classList.remove("show-chapters"));
    el.scrub.addEventListener("focus", () => el.scrubWrap.classList.add("show-chapters"));
    el.scrub.addEventListener("blur", () => el.scrubWrap.classList.remove("show-chapters"));
    el.scrub.addEventListener("pointerdown", () => {
      this.scrubbing = true;
      this.resumeAfterScrub = this.playing;
      this.setPlaying(false);
    });
    el.scrub.addEventListener("input", () => this.seek(Number(el.scrub.value)));
    window.addEventListener("pointerup", () => this.endScrub());
    window.addEventListener("pointercancel", () => this.endScrub());

    window.addEventListener("keydown", (event) => {
      if (event.target instanceof HTMLInputElement || event.target instanceof HTMLSelectElement) return;
      if (event.key === " ") {
        event.preventDefault();
        this.setPlaying(!this.playing);
      } else if (event.key === "ArrowLeft") {
        this.seek(Math.max(0, this.engine.state().time - 1000));
      } else if (event.key === "ArrowRight") {
        this.seek(Math.min(this.engine.duration, this.engine.state().time + 1000));
      } else if (event.key === "f" || event.key === "F") {
        void this.setFullscreen(!this.fullscreen);
      }
    });

    el.fullscreenBtn.onclick = () => void this.setFullscreen(!this.fullscreen);
    // 用户按系统手势 / Esc 退出了系统全屏：同步退出页面内全屏。
    document.addEventListener("fullscreenchange", () => {
      if (!document.fullscreenElement && this.fullscreen) void this.setFullscreen(false);
    });
    // 全屏时点画面空白处显示 / 隐藏控制栏（像视频）；点到回看入口等交互元素不拦截。
    el.stageFrame.addEventListener("click", (event) => {
      if (!this.fullscreen || (event.target as HTMLElement).closest("[data-interactive]")) return;
      if (document.body.classList.contains("controls-hidden")) this.showControls();
      else document.body.classList.add("controls-hidden");
    });
    el.transport.addEventListener("pointerdown", () => this.showControls());
    window.addEventListener("resize", () => this.fitStage());
    window.addEventListener("orientationchange", () => this.fitStage());
  }
}
