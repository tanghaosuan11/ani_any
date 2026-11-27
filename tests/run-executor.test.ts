import { describe, expect, it } from "vitest";
import { runExclusive } from "../scripts/lib/run-executor";

describe("写入口串行", () => {
  it("按提交顺序执行", async () => {
    let release!: () => void;
    const gate = new Promise<void>((resolve) => {
      release = resolve;
    });
    const events: string[] = [];
    const first = runExclusive(async () => {
      events.push("a-start");
      await gate;
      events.push("a-end");
    });
    const second = runExclusive(async () => {
      events.push("b");
    });

    await Promise.resolve();
    expect(events).toEqual(["a-start"]);
    release();
    await Promise.all([first, second]);
    expect(events).toEqual(["a-start", "a-end", "b"]);
  });
});
