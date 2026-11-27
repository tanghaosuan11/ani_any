import { describe, expect, it } from "vitest";
import type { CoverageReport } from "@aniany/contracts";
import { coverageGate } from "../scripts/lib/run-artifacts";

describe("发布门禁（coverage）", () => {
  const fail: CoverageReport = {
    schemaVersion: "coverage/1",
    status: "fail",
    coverage: {
      steps: [],
      unmatchedBeats: [],
      unresolvedNodes: [],
    },
    diagnostics: [
      { code: "COVERAGE_MISSING_STEP", severity: "error", message: "内容步骤 s3 没有任何 beat 覆盖" },
      { code: "COVERAGE_OMITTED_STEP", severity: "info", message: "内容步骤 s2 按导演策略不讲" },
    ],
  };

  it("缺省（report）只记录不拒绝", () => {
    expect(coverageGate(fail, undefined)).toBeUndefined();
    expect(coverageGate(fail, "report")).toBeUndefined();
  });

  it("strict 有 error 就拒绝发布", () => {
    expect(coverageGate(fail, "strict")).toBe("覆盖检查不通过：内容步骤 s3 没有任何 beat 覆盖");
  });

  it("没有 coverage 阶段时不拒绝", () => {
    expect(coverageGate({ ...fail, status: "pass", diagnostics: [] }, "strict")).toBeUndefined();
    expect(coverageGate(undefined, "strict")).toBeUndefined();
  });
});
