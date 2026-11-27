import { describe, expect, it } from "vitest";
import { PNG } from "pngjs";
import { diffPng } from "../../scripts/lib/debug/pixel-diff";

function png(width: number, height: number, paint?: (index: number) => [number, number, number]): PNG {
  const image = new PNG({ width, height });
  for (let index = 0; index < width * height; index++) {
    const [r, g, b] = paint?.(index) ?? [0, 0, 0];
    image.data[index * 4] = r;
    image.data[index * 4 + 1] = g;
    image.data[index * 4 + 2] = b;
    image.data[index * 4 + 3] = 255;
  }
  return image;
}

describe("像素 diff", () => {
  it("相同图片没有差异", () => {
    const result = diffPng(png(2, 2), png(2, 2));
    expect(result.changed).toBe(0);
    expect(result.ratio).toBe(0);
    expect(result.total).toBe(4);
  });

  it("一个像素不同", () => {
    const result = diffPng(
      png(2, 2),
      png(2, 2, (index) => (index === 0 ? [255, 255, 255] : [0, 0, 0]))
    );
    expect(result.changed).toBe(1);
    expect(result.ratio).toBeCloseTo(0.25);
    expect(result.diff.width).toBe(2);
    expect(result.diff.height).toBe(2);
  });

  it("尺寸不一致时报错", () => {
    expect(() => diffPng(png(2, 2), png(3, 3))).toThrow(/尺寸不一致/);
  });
});
