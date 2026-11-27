import { describe, expect, it } from "vitest";
import { fitViewport } from "../apps/player-mobile/src/player/fit";
import { settle } from "../apps/player-mobile/src/player/playhead";

describe("播放器嵌入：等比适配", () => {
  it("按短边缩放并居中", () => {
    expect(fitViewport({ width: 400, height: 400 }, { width: 1920, height: 1080 })).toEqual({
      scale: 400 / 1920,
      offsetX: 0,
      offsetY: (400 - 1080 * (400 / 1920)) / 2,
    });
  });

  it("容器未布局时不出画面", () => {
    expect(fitViewport({ width: 0, height: 300 }, { width: 1920, height: 1080 })).toBeUndefined();
  });
});

describe("播放器嵌入：片尾行为", () => {
  it("中间时刻原样返回", () => {
    expect(settle(150, 1000, false)).toEqual({ time: 150, ended: false });
  });

  it("不循环时停在片尾并报告结束", () => {
    expect(settle(1000, 1000, false)).toEqual({ time: 1000, ended: true });
  });

  it("循环时回到开头且不报告结束", () => {
    expect(settle(1000, 1000, true)).toEqual({ time: 0, ended: false });
  });

  it("空片长直接结束", () => {
    expect(settle(0, 0, false)).toEqual({ time: 0, ended: true });
  });
});
