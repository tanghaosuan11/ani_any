import { describe, expect, it } from "vitest";
import { splitSentences } from "../src/index";

describe("splitSentences 确定性分句", () => {
  it("按句末标点切成句子", () => {
    expect(splitSentences("先看这个方程。移项，两边减去 3。得到结果。")).toEqual([
      "先看这个方程",
      "移项，两边减去 3",
      "得到结果",
    ]);
  });

  it("逗号不是句边界", () => {
    expect(splitSentences("移项，两边同时减去 3")).toEqual(["移项，两边同时减去 3"]);
  });

  it("换行也切句", () => {
    expect(splitSentences("第一句\n第二句")).toEqual(["第一句", "第二句"]);
  });

  it("空文本返回空数组", () => {
    expect(splitSentences("")).toEqual([]);
    expect(splitSentences("   ")).toEqual([]);
  });
});
