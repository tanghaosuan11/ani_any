import { describe, expect, it } from "vitest";
import { expandPattern, readAtPath, setAtPath, setPatternAt } from "../../apps/debugger/src/lib/json-path";

describe("点路径读写", () => {
  it("读取嵌套字段", () => {
    expect(readAtPath({ frame: { intent: "why" } }, "frame.intent")).toBe("why");
  });

  it("写回不修改原对象", () => {
    const source = { frame: { intent: "why" }, claims: [{ id: "c1" }] };
    const next = setAtPath(source, "frame.intent", "solve") as typeof source;
    expect(next.frame.intent).toBe("solve");
    expect(source.frame.intent).toBe("why");
  });

  it("缺失路径返回 undefined 且不改动", () => {
    const source = { frame: { intent: "why" } };
    expect(readAtPath(source, "a.b.c")).toBeUndefined();
    expect(setAtPath(source, "a.b", 1)).toEqual(source);
  });

  it("数组下标可读", () => {
    expect(readAtPath({ claims: [{ id: "c1" }] }, "claims.0.id")).toBe("c1");
  });

  it("通配展开数组项", () => {
    const value = { claims: [{ verification: "verified" }, { verification: "unverified" }] };
    expect(expandPattern(value, "claims[].verification").map((match) => match.value)).toEqual(["verified", "unverified"]);
  });

  it("按匹配序号写回通配路径", () => {
    const value = { claims: [{ verification: "verified" }, { verification: "unverified" }] };
    const next = setPatternAt(value, "claims[].verification", 1, "assumption") as typeof value;
    expect(next.claims[1]!.verification).toBe("assumption");
    expect(next.claims[0]!.verification).toBe("verified");
  });
});
