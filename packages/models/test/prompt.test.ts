import { describe, expect, it } from "vitest";
import { definePrompt } from "../src/index";

describe("版本化提示词（promptVersion）", () => {
  it("render 填充占位符", () => {
    const p = definePrompt("t", "sys", "你好 {name}，答案是 {answer}");
    expect(p.render({ name: "小明", answer: 42 })).toEqual({ system: "sys", user: "你好 小明，答案是 42" });
  });

  it("改内容自动变 version", () => {
    const a = definePrompt("t", "sys", "从问题抽取概念");
    const b = definePrompt("t", "sys", "从问题抽取概念和关系");
    expect(a.version).not.toBe(b.version);
  });

  it("相同内容 version 稳定", () => {
    const a = definePrompt("t", "sys", "abc");
    const b = definePrompt("t", "sys", "abc");
    expect(a.version).toBe(b.version);
  });
});
