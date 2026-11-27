import { describe, expect, it } from "vitest";
import { RELATION_KINDS, toRelationKind } from "../src/index";

describe("关系类型（封闭枚举）", () => {
  it("枚举值保留，其它落 other", () => {
    for (const kind of RELATION_KINDS) expect(toRelationKind(kind)).toBe(kind);
    expect(toRelationKind("part_of")).toBe("other");
    expect(toRelationKind("使用公式")).toBe("other");
    expect(toRelationKind(undefined)).toBe("other");
  });
});
