import type { Mat3, Vec2 } from "@aniany/contracts";

/**
 * 2D 仿射矩阵工具（SVG/CSS 的 `matrix(a b c d e f)` 约定）。
 * 示意图装配只用它做「放置 + 旋转 + 缩放 + pivot」。
 */

export const IDENTITY: Mat3 = { a: 1, b: 0, c: 0, d: 1, e: 0, f: 0 };

/** m1 * m2（先应用 m2，再应用 m1）。 */
export function multiply(m1: Mat3, m2: Mat3): Mat3 {
  return {
    a: m1.a * m2.a + m1.c * m2.b,
    b: m1.b * m2.a + m1.d * m2.b,
    c: m1.a * m2.c + m1.c * m2.d,
    d: m1.b * m2.c + m1.d * m2.d,
    e: m1.a * m2.e + m1.c * m2.f + m1.e,
    f: m1.b * m2.e + m1.d * m2.f + m1.f,
  };
}

export function translate(x: number, y: number): Mat3 {
  return { a: 1, b: 0, c: 0, d: 1, e: x, f: y };
}

export function rotateRadians(radians: number): Mat3 {
  const c = Math.cos(radians);
  const s = Math.sin(radians);
  return { a: c, b: s, c: -s, d: c, e: 0, f: 0 };
}

export function rotate(degrees: number): Mat3 {
  return rotateRadians((degrees * Math.PI) / 180);
}

export function scale(factor: number): Mat3 {
  return { a: factor, b: 0, c: 0, d: factor, e: 0, f: 0 };
}

/** 放置 + 绕 pivot 旋转/缩放：T(at) · T(p) · R · S · T(-p)。 */
export function placeMatrix(at: Vec2, degrees: number, factor: number, pivot: Vec2): Mat3 {
  let m = translate(at.x, at.y);
  m = multiply(m, translate(pivot.x, pivot.y));
  if (degrees !== 0) m = multiply(m, rotate(degrees));
  if (factor !== 1) m = multiply(m, scale(factor));
  m = multiply(m, translate(-pivot.x, -pivot.y));
  return m;
}

export function applyMatrix(m: Mat3, p: Vec2): Vec2 {
  return { x: m.a * p.x + m.c * p.y + m.e, y: m.b * p.x + m.d * p.y + m.f };
}

export function matrixString(m: Mat3): string {
  const clean = (v: number): number => (Math.abs(v) < 1e-9 ? 0 : v);
  return `matrix(${clean(m.a)},${clean(m.b)},${clean(m.c)},${clean(m.d)},${m.e},${m.f})`;
}
