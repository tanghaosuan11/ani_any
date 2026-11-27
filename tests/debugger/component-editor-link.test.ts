import { describe, expect, it } from "vitest";
import { componentEditorHref } from "../../apps/debugger/src/lib/component-editor-link";

describe("组件编辑器链接", () => {
  it("带上 type 与 props", () => {
    const href = componentEditorHref("http://127.0.0.1:3457", "text", { text: "a b" });
    const url = new URL(href);
    expect(url.searchParams.get("type")).toBe("text");
    expect(JSON.parse(url.searchParams.get("props")!)).toEqual({ text: "a b" });
  });

  it("带 profile 时一并传", () => {
    const href = componentEditorHref("http://127.0.0.1:3457", "diagram", {}, "circuit");
    expect(new URL(href).searchParams.get("profile")).toBe("circuit");
  });

  it("末尾斜杠不重复", () => {
    expect(componentEditorHref("http://127.0.0.1:3457/", "text", {})).toBe(
      "http://127.0.0.1:3457/?type=text&props=%7B%7D"
    );
  });
});
