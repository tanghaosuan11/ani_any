import { describe, expect, it } from "vitest";
import { colorTokenOfText, fontSizeOfText, textStyleOf } from "@aniany/components";
import { TEXT_TOKEN_SIZE, TYPE_SCALE } from "@aniany/core";

describe("文本样式属性", () => {
  it("内联字号优先于 token", () => {
    expect(fontSizeOfText({ styleToken: "text.title", fontSize: 19 })).toBe(19);
  });

  it("缺字号时用 token 再回退正文", () => {
    expect(fontSizeOfText({ styleToken: "text.title" })).toBe(TEXT_TOKEN_SIZE["text.title"]);
    expect(fontSizeOfText({})).toBe(TYPE_SCALE.body);
  });

  it("颜色 token 缺省回退", () => {
    expect(colorTokenOfText({ colorToken: "accent.primary" }, "text.primary")).toBe("accent.primary");
    expect(colorTokenOfText({}, "text.primary")).toBe("text.primary");
  });

  it("空样式返回 undefined", () => {
    expect(textStyleOf({})).toBeUndefined();
  });

  it("divider 只在允许时保留", () => {
    expect(textStyleOf({ divider: true })).toBeUndefined();
    expect(textStyleOf({ divider: true }, { divider: true })).toEqual({ divider: true });
  });
});
