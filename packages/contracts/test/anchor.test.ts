import { describe, expect, it } from "vitest";
import { AnchorRefSchema, SideSchema } from "../src/index";

describe("anchor 锚点引用", () => {
  it("正例：完整锚点引用", () => {
    expect(AnchorRefSchema.safeParse({ nodeId: "a", side: "top", offset: 0.5 }).success).toBe(true);
  });

  it("只给 nodeId 时用缺省边", () => {
    expect(AnchorRefSchema.safeParse({ nodeId: "a" }).success).toBe(true);
  });

  it("反例：非法 side", () => {
    expect(SideSchema.safeParse("diagonal").success).toBe(false);
  });

  it("反例：offset 越界", () => {
    expect(AnchorRefSchema.safeParse({ nodeId: "a", side: "left", offset: 1.5 }).success).toBe(false);
  });
});
