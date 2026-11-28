import { describe, expect, it } from "vitest";
import { breakLines, spanRects } from "@aniany/core";

const fs = 10; // 字号 10：汉字 10px、西文 6px、空格 2.24px
const texts = (text: string, maxWidth?: number) => breakLines(text, { fontSize: fs, ...(maxWidth !== undefined ? { maxWidth } : {}) }).map((l) => l.text);

describe("确定性断行", () => {
  it("放得下时一行；不给宽度时只按 \\n 换行", () => {
    expect(texts("一二三四", 100)).toEqual(["一二三四"]);
    expect(texts("一二\n三四")).toEqual(["一二", "三四"]);
  });

  it("中文按字宽贪心折行，每行不超过可用宽度", () => {
    const lines = breakLines("一二三四五六七", { fontSize: fs, maxWidth: 30 });
    expect(lines.map((l) => l.text)).toEqual(["一二三", "四五", "六七"]);
    for (const line of lines) expect(line.width).toBeLessThanOrEqual(30);
  });

  it("避头：句读与右引号不行首", () => {
    // 宽 30 本可放「一二三」，但「，」不能落到第二行行首 → 「三，」一起到下一行。
    expect(texts("一二三，四五", 30)).toEqual(["一二", "三，", "四五"]);
    expect(texts("一二“三”四", 30)).toEqual(["一二", "“三”", "四"]);
  });

  it("避尾：左括号与左引号不行尾", () => {
    expect(texts("一二（三）", 30)).toEqual(["一二", "（三）"]);
  });

  it("下标跟随前一个字母", () => {
    expect(texts("碳CO₂", 30)).toEqual(["碳", "CO₂"]);
  });

  it("西文单词与数字整体不拆；行首空白丢弃", () => {
    expect(texts("hello world", 40)).toEqual(["hello", "world"]);
    expect(texts("g = 9.8 米", 40)).toEqual(["g = 9.8", "米"]);
  });

  it("keepUnits 不拆数字与单位", () => {
    const lines = breakLines("速度 20 m/s，位移 50 m", { fontSize: fs, maxWidth: 60, keepUnits: true }).map((line) => line.text);
    expect(lines.some((line) => line.includes("20 m/s"))).toBe(true);
    expect(lines.some((line) => line.includes("50 m"))).toBe(true);
    expect(lines.every((line) => !/^m\/s/.test(line) && !/\d$/.test(line))).toBe(true);
  });

  it("keepUnits 不拆复合单位与简单公式", () => {
    const lines = breakLines("m/s² 和 kg·m/s²，t = v0/|a| = 5 s", { fontSize: fs, maxWidth: 60, keepUnits: true }).map((line) => line.text);
    expect(lines.some((line) => line.includes("m/s²"))).toBe(true);
    expect(lines.some((line) => line.includes("kg·m/s²"))).toBe(true);
    expect(lines.some((line) => line.includes("v0/|a|"))).toBe(true);
  });

  it("超长西文词才逐字硬断", () => {
    const lines = texts("abcdefghij", 30);
    expect(lines.join("")).toBe("abcdefghij");
    expect(lines.every((l) => l.length <= 5)).toBe(true);
  });

  it("行的 start/end 与原文切片一致", () => {
    const source = "一二三，四五 abc";
    for (const line of breakLines(source, { fontSize: fs, maxWidth: 30 })) {
      expect(source.slice(line.start, line.end)).toBe(line.text);
    }
  });
});

describe("孤字", () => {
  it("末行一个字时前移一个字", () => {
    expect(texts("一二三四五六七", 30)).toEqual(["一二三", "四五", "六七"]);
  });

  it("末行两个字不调整", () => {
    expect(texts("一二三四五六", 30)).toEqual(["一二三", "四五六"]);
  });

  it("避头标点不硬拉下来", () => {
    expect(texts("一二三四五六七八，九", 30)).toEqual(["一二三", "四五六", "七八，", "九"]);
  });

  it("西文单词不拆开", () => {
    expect(texts("hello world a", 33)).toEqual(["hello", "world", "a"]);
  });

  it("单行段落不调整", () => {
    expect(texts("一二三", 30)).toEqual(["一二三"]);
  });

});

describe("片段位置框", () => {
  it("跨行片段返回多个框，x / 宽度按字宽、y 按行号", () => {
    const lines = breakLines("一二三四五六", { fontSize: fs, maxWidth: 30 });
    // 片段「三四」：第 0 行第 3 个字 + 第 1 行第 1 个字。
    const rects = spanRects(lines, { start: 2, end: 4 }, { fontSize: fs, lineHeight: 14 });
    expect(rects).toEqual([
      { x: 20, y: 0, width: 10, height: 14 },
      { x: 0, y: 14, width: 10, height: 14 },
    ]);
  });
});
