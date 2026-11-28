import { describe, expect, it } from "vitest";
import type { KernelNode } from "@aniany/contracts";
import { timelineRecipe, type TimelineProps } from "../src/index";

const ctx = (maxWidth?: number) => ({
  entityId: "s1:timeline",
  ref: (localId: string) => (localId === "root" ? "s1:timeline" : `s1:timeline#${localId}`),
  ...(maxWidth !== undefined ? { maxWidth } : {}),
});

function texts(node: KernelNode): string[] {
  if (node.kind === "leaf") return node.shape.kind === "text" ? [node.shape.runs.map((run) => run.text).join("")] : [];
  if (node.kind === "transform") return texts(node.child);
  return node.children.flatMap(texts);
}

const PROPS: TimelineProps = {
  events: [
    { id: "e1", marker: "605", title: "隋代：创立", detail: "隋炀帝设进士科，科举制正式形成。" },
    { id: "e2", marker: "唐", title: "唐代：完善", detail: "常科与殿试、武举逐步完备。" },
    { id: "e3", marker: "1905", title: "清末：废止", detail: "清廷废除科举，科举制退出历史舞台。" },
  ],
};

describe("时间轴（visual.timeline）", () => {
  it("包含事件标题、详情与轴上标记", () => {
    const all = texts(timelineRecipe().expand(PROPS, ctx()));
    expect(all).toContain("隋代：创立");
    expect(all).toContain("清廷废除科举，科举制退出历史舞台。");
    expect(all).toContain("605");
  });

  it("显示事件进度", () => {
    const all = texts(timelineRecipe().expand(PROPS, ctx()));
    expect(all).toContain("1 / 3");
    expect(all).toContain("3 / 3");
  });

  it("每个事件暴露可寻址部件", () => {
    const parts = timelineRecipe().parts!(PROPS);
    expect(parts.map((part) => part.name)).toEqual(["event-e1", "event-e2", "event-e3"]);
  });

  it("测量高度随事件内容增长", () => {
    const recipe = timelineRecipe();
    const base = recipe.measure!(PROPS, { maxWidth: 900 })!.height;
    const longer = recipe.measure!(
      {
        events: PROPS.events!.map((event) => ({
          ...event,
          detail: `${event.detail ?? ""} 这一段补充说明会让事件卡多出一行，时间轴整体需要更高。`,
        })),
      },
      { maxWidth: 900 }
    )!.height;
    expect(longer).toBeGreaterThan(base);
  });

  it("宽画布上左右交替", () => {
    const events = Array.from({ length: 4 }, (_, index) => ({ id: `e${index}`, title: `事件 ${index + 1}` }));
    const node = timelineRecipe().expand({ events }, ctx(1400));
    const xs: number[] = [];
    const walk = (candidate: KernelNode): void => {
      if (candidate.kind === "leaf") return;
      if (candidate.kind === "transform") {
        const child = candidate.child;
        if (child.kind === "leaf" && child.id?.includes("#panel-")) xs.push(candidate.matrix.e);
        else walk(child);
        return;
      }
      candidate.children.forEach(walk);
    };
    walk(node);
    expect(xs).toHaveLength(4);
    expect(xs[0]!).toBeLessThan(xs[1]!);
    expect(xs[2]!).toBeLessThan(xs[1]!);
    expect(xs[2]!).toBeLessThan(xs[3]!);
  });

  it("测量宽度使用给定宽度", () => {
    const recipe = timelineRecipe();
    const size = recipe.measure!(PROPS, { maxWidth: 900 })!;
    const root = recipe.expand(PROPS, ctx(900));
    if (root.kind !== "group") throw new Error("应为 group");
    expect(size.width).toBe(900);
  });
});
