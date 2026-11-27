import { describe, expect, it } from "vitest";
import { lerpPath, sampleBakedPath } from "../src/parametric";

describe("path 插值", () => {
  it("同结构逐数字插值", () => {
    expect(lerpPath("M0 0 L10 10", "M0 0 L20 20", 0.5)).toBe("M0 0 L15 15");
  });

  it("结构不同返回 undefined", () => {
    expect(lerpPath("M0 0 L10 10", "M0 0 L10 10 L20 20", 0.5)).toBeUndefined();
  });

  it("越界取端点", () => {
    const curve = {
      kind: "baked" as const,
      parameter: "a",
      samples: [
        { parameter: 0, path: "M0 0 L10 10" },
        { parameter: 1, path: "M0 0 L20 20" },
      ],
    };
    expect(sampleBakedPath(curve, -1)).toBe("M0 0 L10 10");
    expect(sampleBakedPath(curve, 2)).toBe("M0 0 L20 20");
    expect(sampleBakedPath(curve, 0.5)).toBe("M0 0 L15 15");
  });

  it("结构不兼容时取最近档", () => {
    const curve = {
      kind: "baked" as const,
      parameter: "a",
      samples: [
        { parameter: 0, path: "M0 0 L10 10" },
        { parameter: 1, path: "M0 0 L10 10 L20 20" },
      ],
    };
    expect(sampleBakedPath(curve, 0.2)).toBe("M0 0 L10 10");
    expect(sampleBakedPath(curve, 0.8)).toBe("M0 0 L10 10 L20 20");
  });
});
