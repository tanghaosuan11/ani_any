import type { Easing } from "@aniany/contracts";

/** 统一缓动实现：renderer/runtime 共用，避免线性/缓动口径分叉。 */
export function applyEasing(progress: number, easing: Easing | undefined): number {
  const x = Math.min(1, Math.max(0, progress));
  if (easing === "easeOut") return easeOutCubic(x);
  if (easing === "easeInOut") return x * x * (3 - 2 * x);
  if (easing === "backOut") return easeOutBack(x);
  return x;
}

/** 先略冲过终点再回落（弹出）：终点为 1，中途最高约 1.1。 */
export function easeOutBack(progress: number): number {
  const x = Math.min(1, Math.max(0, progress));
  const c1 = 1.70158;
  const c3 = c1 + 1;
  return 1 + c3 * Math.pow(x - 1, 3) + c1 * Math.pow(x - 1, 2);
}

/** 先快后慢（入场淡入/位移动画常用）。 */
export function easeOutCubic(progress: number): number {
  const x = Math.min(1, Math.max(0, progress));
  const u = 1 - x;
  return 1 - u * u * u;
}
