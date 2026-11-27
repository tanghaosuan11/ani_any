import { describe, expect, it } from "vitest";
import { pathBounds } from "@aniany/debug-core";

describe("overlay 路径边界", () => {
  it("直线 / 折线", () => {
    expect(pathBounds("M0 0 L10 0 L10 5 Z")).toEqual({ x: 0, y: 0, width: 10, height: 5 });
  });

  it("相对命令与曲线控制点", () => {
    const bounds = pathBounds("m 5 5 l 10 0 q 5 10 0 20 z");
    expect(bounds).toEqual({ x: 5, y: 5, width: 15, height: 20 });
  });

  it("空路径返回 undefined", () => {
    expect(pathBounds("")).toBeUndefined();
  });
});
