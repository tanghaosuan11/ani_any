import { describe, expect, it } from "vitest";
import { newRunId } from "../scripts/lib/run-id";

describe("runId 工厂", () => {
  it("统一前缀且不重复", () => {
    const a = newRunId();
    const b = newRunId();
    expect(a.startsWith("run-")).toBe(true);
    expect(a).not.toBe(b);
  });
});
