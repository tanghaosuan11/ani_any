import type { Mat3 } from "@aniany/contracts";

/** 矩阵 → RN Skia 的 9 元组，顺序是 [scaleX, skewX, transX, skewY, scaleY, transY, …]。 */
export function matrixArray(m: Mat3): number[] {
  return [m.a, m.c, m.e, m.b, m.d, m.f, 0, 0, 1];
}
