import type { BakedParametricCurve } from "@aniany/contracts";

/** path 里的数字（含负号、小数、指数）；命令结构靠「数字归一化」比较。 */
const NUMBER = /-?\d*\.?\d+(?:e[-+]?\d+)?/gi;

function skeleton(path: string): string {
  return path.replace(NUMBER, "#");
}

/** 同结构的 path 逐数字插值；结构不同返回 undefined（调用方退回最近档）。 */
export function lerpPath(a: string, b: string, t: number): string | undefined {
  if (skeleton(a) !== skeleton(b)) return undefined;
  const from = a.match(NUMBER) ?? [];
  const to = b.match(NUMBER) ?? [];
  if (from.length !== to.length) return undefined;
  let index = 0;
  return a.replace(NUMBER, () => {
    const start = Number(from[index]!);
    const end = Number(to[index]!);
    index++;
    return String(Math.round((start + (end - start) * t) * 100) / 100);
  });
}

/** 按参数值在烘焙档之间插值；越界取端点，结构不兼容取最近档。 */
export function sampleBakedPath(curve: BakedParametricCurve, value: number): string {
  const samples = [...curve.samples].sort((a, b) => a.parameter - b.parameter);
  if (samples.length === 0) return "";
  if (value <= samples[0]!.parameter) return samples[0]!.path;
  const last = samples[samples.length - 1]!;
  if (value >= last.parameter) return last.path;
  for (let index = 1; index < samples.length; index++) {
    const low = samples[index - 1]!;
    const high = samples[index]!;
    if (value > high.parameter) continue;
    const span = high.parameter - low.parameter;
    const t = span === 0 ? 0 : (value - low.parameter) / span;
    return lerpPath(low.path, high.path, t) ?? (t < 0.5 ? low.path : high.path);
  }
  return last.path;
}
