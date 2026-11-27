import { describe, expect, it } from "vitest";
import { parseOption, parsePracticeArgs } from "../scripts/lib/run-options";

describe("生成参数：练习策略", () => {
  it("缺省不带 practice", () => {
    expect(parsePracticeArgs(["题目", "--offline"])).toEqual({ args: ["题目", "--offline"] });
  });

  it("--practice=off 关闭练习", () => {
    expect(parsePracticeArgs(["--practice=off", "题目"])).toEqual({
      practice: { choice: "off", fill: "off", assignment: "off", text: "off" },
      args: ["题目"],
    });
  });

  it("--practice drag 切换拖拽", () => {
    expect(parsePracticeArgs(["--practice", "drag", "题目"])).toEqual({
      practice: { choice: "auto", fill: "auto", assignment: "drag" },
      args: ["题目"],
    });
  });

  it("--practice=text 开启开放作答", () => {
    expect(parsePracticeArgs(["--practice=text", "题目"])).toEqual({
      practice: { choice: "auto", fill: "auto", assignment: "off", text: "auto" },
      args: ["题目"],
    });
  });

  it("--objects 强制开启物体场景", () => {
    expect(parsePracticeArgs(["--objects", "题目"])).toEqual({ objects: true, args: ["题目"] });
    expect(parsePracticeArgs(["--no-objects", "题目"])).toEqual({ objects: false, args: ["题目"] });
  });

  it("未知取值报错", () => {
    expect(() => parsePracticeArgs(["--practice=nope"])).toThrow(/未知 practice/);
  });
});

describe("生成参数：带值选项", () => {
  it("同时支持空格与等号取值", () => {
    expect(parseOption(["--mode", "answer", "题目"], "--mode")).toEqual({ value: "answer", rest: ["题目"] });
    expect(parseOption(["--mode=lesson", "题目"], "--mode")).toEqual({ value: "lesson", rest: ["题目"] });
    expect(parseOption(["题目"], "--document")).toEqual({ rest: ["题目"] });
  });
});
