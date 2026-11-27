import { describe, expect, it } from "vitest";
import { parseNotes, serializeNotes, setNote, setStar } from "../../apps/debugger/src/lib/run-notes";

describe("运行备注", () => {
  it("坏数据解析成空表", () => {
    expect(parseNotes(null)).toEqual({});
    expect(parseNotes("not json")).toEqual({});
    expect(parseNotes("[1,2]")).toEqual({});
    expect(parseNotes('{"a":1}')).toEqual({});
  });

  it("只保留 star 与 note", () => {
    const parsed = parseNotes(
      JSON.stringify({
        a: { star: true, note: "  记一下  ", updatedAt: "2026-11-15T00:00:00.000Z", extra: 1 },
        b: { star: false },
      })
    );
    expect(parsed.a?.star).toBe(true);
    expect(parsed.a?.note).toBe("记一下");
    expect(parsed.b?.star).toBeUndefined();
    expect(parsed.b?.note).toBeUndefined();
  });

  it("设置收藏不丢备注", () => {
    const withNote = setNote({}, "run-1", "复现现场");
    const starred = setStar(withNote, "run-1", true);
    expect(starred["run-1"]?.note).toBe("复现现场");
    expect(starred["run-1"]?.star).toBe(true);
  });

  it("清空备注保留收藏", () => {
    const starred = setStar({}, "run-1", true);
    const cleared = setNote(starred, "run-1", "   ");
    expect(cleared["run-1"]?.star).toBe(true);
    expect(cleared["run-1"]?.note).toBeUndefined();
  });

  it("序列化后能原样读回", () => {
    const notes = setStar(setNote({}, "run-1", "x"), "run-1", true);
    expect(parseNotes(serializeNotes(notes))).toEqual(notes);
  });
});
