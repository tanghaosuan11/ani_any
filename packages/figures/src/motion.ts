import type { SceneAnimation, Vec2 } from "@aniany/contracts";

/**
 * 确定性 2D 运动学（编译期烘焙）。
 *
 * 只做「示意图级」运动：滚轮、斜面、抛体。固定步长采样，纯函数；
 * 输出 `SceneAnimation[]`（translate/rotate/scale 轨道），由 compile 写进 playable。
 *
 * 坐标约定：与画布一致，y 向下；角度单位度；屏幕正 rotate 为顺时针。
 */

const DEFAULT_DT = 1000 / 60;

export interface MotionSample {
  /** 毫秒（相对运动起点）。 */
  t: number;
  x: number;
  y: number;
  /** 朝向（度）。 */
  angle: number;
}

function round(n: number): number {
  return Math.round(n * 1e6) / 1e6;
}

function sampleTimes(duration: number, dt: number): number[] {
  if (!(duration >= 0) || !(dt > 0)) throw new Error("duration 必须 >= 0 且 dt > 0");
  const count = Math.floor(duration / dt);
  const times: number[] = [];
  for (let i = 0; i <= count; i++) times.push(Math.min(duration, i * dt));
  if (times[times.length - 1] !== duration) times.push(duration);
  return times;
}

export interface RollingOptions {
  radius: number;
  /** 初速度（px/s）。 */
  velocity?: number;
  /** 加速度（px/s²）。 */
  acceleration?: number;
  /** 时长（ms）。 */
  duration: number;
  /** 采样步长（ms，默认 1000/60）。 */
  dt?: number;
  start?: Vec2;
  /** 1 = 向右滚，-1 = 向左滚。 */
  direction?: 1 | -1;
}

/**
 * 无滑滚动：x = v0 t + ½at²，angle = distance / radius（度）。
 * 向右滚时 wheel 顺时针（正角度）。
 */
export function simulateRolling(options: RollingOptions): MotionSample[] {
  const { radius, velocity = 0, acceleration = 0, duration, dt = DEFAULT_DT, start = { x: 0, y: 0 }, direction = 1 } = options;
  if (!(radius > 0)) throw new Error("radius 必须 > 0");

  return sampleTimes(duration, dt).map((t) => {
    const s = t / 1000;
    const distance = velocity * s + 0.5 * acceleration * s * s;
    return {
      t,
      x: round(start.x + direction * distance),
      y: round(start.y),
      angle: round(((direction * distance) / radius) * (180 / Math.PI)),
    };
  });
}

export interface InclineOptions {
  radius: number;
  /** 斜面角（度，相对水平，向下为正）。 */
  angleDeg: number;
  /** 重力加速度（px/s²，默认 980）。 */
  gravity?: number;
  duration: number;
  dt?: number;
  start?: Vec2;
}

/** 斜面滚动：a = g·sinθ，沿斜面向下。 */
export function simulateIncline(options: InclineOptions): MotionSample[] {
  const { radius, angleDeg, gravity = 980, duration, dt = DEFAULT_DT, start = { x: 0, y: 0 } } = options;
  if (!(radius > 0)) throw new Error("radius 必须 > 0");

  const rad = (angleDeg * Math.PI) / 180;
  const acceleration = gravity * Math.sin(rad);

  return sampleTimes(duration, dt).map((t) => {
    const s = t / 1000;
    const distance = 0.5 * acceleration * s * s;
    return {
      t,
      x: round(start.x + distance * Math.cos(rad)),
      y: round(start.y + distance * Math.sin(rad)),
      angle: round((distance / radius) * (180 / Math.PI)),
    };
  });
}

export interface ProjectileOptions {
  velocity: number;
  /** 发射角（度，相对水平，向上为负 / 向下为正；按屏幕 y 向下）。 */
  angleDeg: number;
  gravity?: number;
  duration: number;
  dt?: number;
  start?: Vec2;
}

/** 抛体：x = vx t，y = vy t + ½g t²（屏幕 y 向下）。 */
export function simulateProjectile(options: ProjectileOptions): MotionSample[] {
  const { velocity, angleDeg, gravity = 980, duration, dt = DEFAULT_DT, start = { x: 0, y: 0 } } = options;
  const rad = (angleDeg * Math.PI) / 180;
  const vx = velocity * Math.cos(rad);
  const vy = velocity * Math.sin(rad);

  return sampleTimes(duration, dt).map((t) => {
    const s = t / 1000;
    const x = start.x + vx * s;
    const y = start.y + vy * s + 0.5 * gravity * s * s;
    const angle = Math.atan2(vy + gravity * s, vx) * (180 / Math.PI);
    return { t, x: round(x), y: round(y), angle: round(angle) };
  });
}

export interface BakeTrackOptions {
  nodeId: string;
  samples: MotionSample[];
  /** translate 的基准：默认用首帧，输出相对位移（叠加在节点布局位置上）。 */
  origin?: Vec2;
  /** rotate/scale 中心（节点局部坐标）。 */
  pivot?: Vec2;
  translate?: boolean;
  rotate?: boolean;
  /** 相对场景起点的额外偏移（ms）。 */
  startAt?: number;
}

/**
 * 把运动采样烘焙成 `SceneAnimation` 轨道：
 * - translate 是相对首帧的位移（tween.translate 语义是偏移量）；
 * - rotate 是绝对角度；
 * - 关键帧时间相对场景起点。
 */
export function bakeMotionTracks(options: BakeTrackOptions): SceneAnimation[] {
  const { nodeId, samples, origin, pivot, translate = true, rotate = true, startAt = 0 } = options;
  if (samples.length === 0) return [];
  const first = origin ?? { x: samples[0]!.x, y: samples[0]!.y };
  const tracks: SceneAnimation[] = [];

  if (translate) {
    tracks.push({
      target: { kind: "node", id: nodeId },
      property: "translate",
      keyframes: samples.map((s) => ({
        at: round(startAt + s.t),
        value: { x: round(s.x - first.x), y: round(s.y - first.y) },
      })),
    });
  }
  if (rotate) {
    tracks.push({
      target: { kind: "node", id: nodeId },
      property: "rotate",
      ...(pivot ? { pivot } : {}),
      keyframes: samples.map((s) => ({ at: round(startAt + s.t), value: round(s.angle) })),
    });
  }
  return tracks;
}

/** 力大小/缩放补间（例如箭头从 0 长到 magnitude）。 */
export function bakeScaleTrack(
  nodeId: string,
  from: number,
  to: number,
  at: number,
  duration: number,
  easing: "linear" | "easeInOut" = "easeInOut"
): SceneAnimation {
  return {
    target: { kind: "node", id: nodeId },
    property: "scale",
    keyframes: [
      { at, value: from },
      { at: at + duration, value: to, easing },
    ],
  };
}
