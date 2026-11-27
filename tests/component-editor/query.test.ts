import { describe, expect, it } from "vitest";
import { parseInitialQuery } from "../../apps/component-editor/src/query";

describe("组件编辑器入口参数", () => {
  it("只给 type 时用默认值", () => {
    expect(parseInitialQuery("?type=text")).toEqual({ type: "text" });
  });

  it("带 profile 时保留", () => {
    expect(parseInitialQuery("?profile=circuit&type=diagram")).toEqual({ profile: "circuit", type: "diagram" });
  });

  it("带 props 时解析成对象", () => {
    const encoded = encodeURIComponent(JSON.stringify({ text: "你好" }));
    expect(parseInitialQuery(`?type=text&props=${encoded}`)).toEqual({ type: "text", props: { text: "你好" } });
  });

  it("props 不是 JSON 时保留错误", () => {
    expect(parseInitialQuery("?type=text&props=%7B")).toMatchObject({ type: "text", error: expect.any(String) });
  });

  it("props 是数组时拒绝", () => {
    expect(parseInitialQuery("?type=text&props=%5B1%5D")).toMatchObject({ error: expect.any(String) });
  });
});
