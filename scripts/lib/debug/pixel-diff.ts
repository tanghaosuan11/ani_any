import pixelmatch from "pixelmatch";
import { PNG } from "pngjs";

export interface PixelDiffResult {
  changed: number;
  total: number;
  ratio: number;
  diff: PNG;
}

export function diffPng(before: PNG, after: PNG, threshold = 0.1): PixelDiffResult {
  if (before.width !== after.width || before.height !== after.height) {
    throw new Error(`图片尺寸不一致：${before.width}×${before.height} vs ${after.width}×${after.height}`);
  }
  const width = before.width;
  const height = before.height;
  const diff = new PNG({ width, height });
  const changed = pixelmatch(before.data, after.data, diff.data, width, height, { threshold });
  return { changed, total: width * height, ratio: changed / (width * height), diff };
}
