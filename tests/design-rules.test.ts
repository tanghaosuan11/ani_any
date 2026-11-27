import { describe, expect, it } from "vitest";
import { auditPlayable } from "../scripts/lib/design-audit";

interface Leaf {
  kind: "leaf";
  id?: string;
  shape: Record<string, unknown>;
  paint: Array<Record<string, unknown>>;
}

const textNode = (id: string, text: string): Leaf => ({
  kind: "leaf",
  id,
  shape: { kind: "text", runs: [{ text }] },
  paint: [{ kind: "fill", token: "text.primary" }],
});

const strokeNode = (id: string, width: number): Leaf => ({
  kind: "leaf",
  id,
  shape: { kind: "path", d: "M0 0 L10 10" },
  paint: [{ kind: "stroke", token: "line.primary", width }],
});

function scenePlayable(children: Leaf[]): string {
  return JSON.stringify({
    schemaVersion: "playable/2",
    documentId: "doc-test",
    theme: { id: "classroom" },
    scene: { root: { kind: "group", children: [{ kind: "group", id: "scene:scene-1", children }] } },
    timeline: [],
    duration: 1000,
  });
}

function playable(children: Leaf[], interactions?: unknown[]): string {
  return JSON.stringify({
    schemaVersion: "playable/2",
    documentId: "doc-test",
    theme: { id: "classroom" },
    scene: { root: { kind: "group", children } },
    timeline: [],
    duration: 1000,
    ...(interactions ? { interactions } : {}),
  });
}

const reveal = (trigger: unknown, targets: unknown[]) => ({
  id: "ii-1",
  kind: "reveal",
  trigger: "t",
  targets: ["a"],
  freezeAt: 0,
  hitAreas: { trigger, targets },
});

const rules = (doc: string) => auditPlayable("test", doc).violations.map((violation) => violation.rule);

describe("行长", () => {
  it("40 个汉字不报行长", () => {
    expect(rules(playable([textNode("a#line-0", "字".repeat(40))]))).toEqual([]);
  });

  it("50 个汉字报行长", () => {
    expect(rules(playable([textNode("a#line-0", "字".repeat(50))]))).toEqual(["R1"]);
  });

  it("80 个西文字母折算 48 字", () => {
    expect(rules(playable([textNode("a#line-0", "a".repeat(80))]))).toEqual(["R1"]);
  });
});

describe("文本块行数", () => {
  const block = (n: number) => playable(Array.from({ length: n }, (_, i) => textNode(`b#line-${i}`, "字")));

  it("6 行不报", () => {
    expect(rules(block(6))).toEqual([]);
  });

  it("7 行报出", () => {
    expect(rules(block(7))).toEqual(["R9"]);
  });
});

describe("描边宽度", () => {
  it("2px 不报", () => {
    expect(rules(playable([strokeNode("s", 2)]))).toEqual([]);
  });

  it("1px 报出", () => {
    expect(rules(playable([strokeNode("s", 1)]))).toEqual(["R7"]);
  });
});

describe("命中区", () => {
  const area = (width: number, height: number, space: "screen" | "world") => ({ x: 0, y: 0, width, height, space });

  it("短边过小报出", () => {
    expect(rules(playable([textNode("t", "点")], [reveal(area(120, 40, "screen"), [area(400, 400, "screen")])]))).toEqual(["R8"]);
  });

  it("边界够大不报", () => {
    expect(rules(playable([textNode("t", "点")], [reveal(area(66, 66, "screen"), [area(400, 400, "screen")])]))).toEqual([]);
  });

  it("世界坐标不参与", () => {
    expect(rules(playable([textNode("t", "点")], [reveal(area(10, 10, "world"), [area(400, 400, "screen")])]))).toEqual([]);
  });
});

describe("强调色预算", () => {
  const accent = (id: string, token: string): Leaf => ({
    kind: "leaf",
    id,
    shape: { kind: "path", d: "M0 0 L10 10" },
    paint: [{ kind: "stroke", token, width: 2 }],
  });

  it("同屏一种强调色不报", () => {
    expect(rules(scenePlayable([accent("m1", "accent.primary"), accent("m2", "accent.primary")]))).toEqual([]);
  });

  it("同屏两种强调色报出", () => {
    expect(rules(scenePlayable([accent("m1", "accent.primary"), accent("m2", "accent.highlight")]))).toEqual(["R6"]);
  });
});
