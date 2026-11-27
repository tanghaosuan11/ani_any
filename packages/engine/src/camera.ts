import type { CameraKeyframe } from "@aniany/contracts";

/**
 * 相机解算（内部模块，正交）。按 layout 的 `spread` 信号选静态取景或按 beat 取景，
 * 幕边界 `cut` 硬切；全 identity 时返回 undefined。screen = (world - c) * zoom + viewport/2。
 */

export interface CameraRect {
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface CameraBeat {
  /** 该 beat 的全局开始时间（ms）。 */
  at: number;
  /** 该 beat 焦点内容的世界 bbox；缺省沿用累计焦点。 */
  focus?: CameraRect;
}

export interface CameraScene {
  /** 该幕画布（世界）尺寸。 */
  canvas: { width: number; height: number };
  /** 该幕在全局时间轴上的起点/终点（ms）。 */
  start: number;
  end: number;
  /** 中立信号：布局累积显示。仅当画布确实大于视口时相机才按 beat 取景，否则静态取景。 */
  spread?: boolean;
  /** 按 beat 的焦点（仅 spread 幕使用）。 */
  beats?: CameraBeat[];
}

export interface CameraInput {
  scenes: CameraScene[];
  viewport: { width: number; height: number };
}

/** 取景留白（内容占视口的比例）。 */
const PADDING = 0.9;
/** 最大缩放：相机永不放大（字号适配归布局），只在内容超出视口时缩小。 */
const ZOOM_MAX = 1;
/** 最小缩放：避免缩到看不见。 */
const ZOOM_MIN = 0.2;

function clamp(v: number, lo: number, hi: number): number {
  return Math.min(hi, Math.max(lo, v));
}

function isIdentityCam(cam: { cx: number; cy: number; zoom: number }, vp: { width: number; height: number }): boolean {
  return cam.zoom === 1 && Math.abs(cam.cx - vp.width / 2) < 0.5 && Math.abs(cam.cy - vp.height / 2) < 0.5;
}

/** 世界矩形是否完整落在当前取景框内。 */
function isVisible(rect: CameraRect, cam: { cx: number; cy: number; zoom: number }, viewport: { width: number; height: number }): boolean {
  const halfW = viewport.width / cam.zoom / 2;
  const halfH = viewport.height / cam.zoom / 2;
  return (
    rect.x >= cam.cx - halfW &&
    rect.x + rect.width <= cam.cx + halfW &&
    rect.y >= cam.cy - halfH &&
    rect.y + rect.height <= cam.cy + halfH
  );
}

/**
 * 整画布取景：画布==视口 → identity；画布比视口大 → 等比缩小到视口内并居中；
 * 画布比视口小 → 只居中、不放大（相机只负责取景，字号适配由布局负责）。
 * 布局已保证画布不小于视口，小画布分支仅作兜底。
 */
export function fitCanvas(
  canvas: { width: number; height: number },
  viewport: { width: number; height: number }
): { cx: number; cy: number; zoom: number } {
  if (canvas.width === viewport.width && canvas.height === viewport.height) {
    return { cx: viewport.width / 2, cy: viewport.height / 2, zoom: 1 };
  }
  const zoom = Math.min(ZOOM_MAX, viewport.width / canvas.width, viewport.height / canvas.height);
  if (!Number.isFinite(zoom) || zoom <= 0) {
    return { cx: viewport.width / 2, cy: viewport.height / 2, zoom: 1 };
  }
  return { cx: canvas.width / 2, cy: canvas.height / 2, zoom };
}

/** 聚焦某个世界矩形：不放大，必要时缩小；中心 clamp 在画布内。 */
export function focusCamera(
  rect: CameraRect,
  viewport: { width: number; height: number },
  canvas: { width: number; height: number }
): { cx: number; cy: number; zoom: number } {
  const rawZoom =
    rect.width > 0 && rect.height > 0
      ? Math.min(viewport.width / rect.width, viewport.height / rect.height) * PADDING
      : ZOOM_MAX;
  const zoom = clamp(rawZoom, ZOOM_MIN, ZOOM_MAX);

  const halfW = viewport.width / zoom / 2;
  const halfH = viewport.height / zoom / 2;
  const cx = canvas.width >= 2 * halfW ? clamp(rect.x + rect.width / 2, halfW, canvas.width - halfW) : canvas.width / 2;
  const cy = canvas.height >= 2 * halfH ? clamp(rect.y + rect.height / 2, halfH, canvas.height - halfH) : canvas.height / 2;
  return { cx, cy, zoom };
}

export function computeCamera(input: CameraInput): CameraKeyframe[] | undefined {
  const { scenes, viewport } = input;
  if (scenes.length === 0) return undefined;

  const frames: CameraKeyframe[] = [];
  let anyNonIdentity = false;

  scenes.forEach((scene, si) => {
    // 一屏放得下（画布不大于视口）就不需要逐步取景，相机不动。
    const larger = scene.canvas.width > viewport.width || scene.canvas.height > viewport.height;
    const spread = scene.spread === true && larger;
    const beats = scene.beats ?? [];

    // 原地幕 / 无 beat：整画布静态取景。
    if (!spread || beats.length === 0) {
      const cam = fitCanvas(scene.canvas, viewport);
      if (!isIdentityCam(cam, viewport)) anyNonIdentity = true;
      frames.push({ at: scene.start, ...cam, ...(si > 0 ? { cut: true } : {}) });
      return;
    }

    // flow/grid 幕：跟随当前 beat 滚动到可见。已在视野内就不动，否则平移过去；
    // 缩放保持稳定，只有当前 beat 的内容本身超出视口才缩小。
    let cam: { cx: number; cy: number; zoom: number } | undefined;
    beats.forEach((beat, bi) => {
      const rect = beat.focus && beat.focus.width > 0 && beat.focus.height > 0 ? beat.focus : undefined;
      if (rect) {
        const target = focusCamera(rect, viewport, scene.canvas);
        if (!cam || target.zoom !== cam.zoom || !isVisible(rect, cam, viewport)) cam = target;
      } else if (!cam) {
        cam = focusCamera({ x: 0, y: 0, width: scene.canvas.width, height: scene.canvas.height }, viewport, scene.canvas);
      }
      if (!isIdentityCam(cam, viewport)) anyNonIdentity = true;
      frames.push({ at: beat.at, ...cam, ...(si > 0 && bi === 0 ? { cut: true } : {}) });
    });
  });

  return anyNonIdentity ? frames : undefined;
}
