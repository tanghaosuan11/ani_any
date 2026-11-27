import { describe, expect, it } from "vitest";
import { SerialExecutor } from "../src/run-executor";

function deferred<T>() {
  let resolve!: (value: T) => void;
  let reject!: (reason?: unknown) => void;
  const promise = new Promise<T>((ok, fail) => {
    resolve = ok;
    reject = fail;
  });
  return { promise, resolve, reject };
}

describe("单进程串行执行器", () => {
  it("按提交顺序执行", async () => {
    const executor = new SerialExecutor();
    const gate = deferred<void>();
    const events: string[] = [];

    const first = executor.run(async () => {
      events.push("a-start");
      await gate.promise;
      events.push("a-end");
      return "a";
    });
    const second = executor.run(async () => {
      events.push("b");
      return "b";
    });

    await Promise.resolve();
    expect(events).toEqual(["a-start"]);

    gate.resolve();
    await expect(first).resolves.toBe("a");
    await expect(second).resolves.toBe("b");
    expect(events).toEqual(["a-start", "a-end", "b"]);
  });

  it("前一个失败不阻塞后续", async () => {
    const executor = new SerialExecutor();
    const events: string[] = [];

    await expect(
      executor.run(async () => {
        events.push("fail");
        throw new Error("boom");
      })
    ).rejects.toThrow("boom");

    await expect(
      executor.run(async () => {
        events.push("next");
        return "ok";
      })
    ).resolves.toBe("ok");

    expect(events).toEqual(["fail", "next"]);
  });
});
