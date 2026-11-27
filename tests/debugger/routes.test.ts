import type { IncomingMessage, ServerResponse } from "node:http";
import { describe, expect, it } from "vitest";
import type { RunDetail, StageDetail } from "@aniany/debug-contracts";
import { handleRequest, type RouteContext } from "../../scripts/debugger/routes";

const ref = { kind: "compile", schemaVersion: "compile/1", contentHash: "c1", storageKey: "k", producerStageId: "compile" };

function detail(status: string, stageRuns: RunDetail["manifest"]["stageRuns"]): RunDetail {
  return {
    runId: "run-test",
    mode: "disk",
    meta: { runId: "run-test", question: "测试题", status },
    manifest: {
      runId: "run-test",
      workflowId: "w",
      workflowVersion: "1",
      status,
      seedHash: "s",
      stageRuns,
      createdAt: "",
      updatedAt: "",
      outputs: status === "completed" ? { compile: ref } : {},
    },
    timing: { totalMs: 100, stages: [{ stageId: "compile", status, ms: 100 }], modelCalls: [] },
  };
}

const stageRun = (stageId: string, status: string, extra: Record<string, unknown> = {}) => ({
  stageId,
  stageRunId: `sr-${stageId}`,
  status,
  contractVersion: "1",
  inputRefs: [],
  attempts: 1,
  repairs: 0,
  startedAt: "",
  ...extra,
});

function fakeSource(kind: "run" | "fixture", value: RunDetail, stage?: StageDetail) {
  return {
    kind,
    debug: {
      open: async () => value,
      stage: async () => {
        if (!stage) throw new Error("没有 compile 阶段");
        return stage;
      },
    },
  };
}

function context(source: unknown, fixtureSource: unknown): RouteContext {
  return {
    source,
    fixtureSource,
    differ: {},
    events: {},
    html: () => "<html></html>",
    commands: new Map(),
  } as unknown as RouteContext;
}

function response(): { res: ServerResponse; state: { status: number; body: string } } {
  const state = { status: 0, body: "" };
  const res = {
    writeHead(status: number) {
      state.status = status;
    },
    end(body?: string) {
      state.body = body ?? "";
    },
  } as unknown as ServerResponse;
  return { res, state };
}

function request(url: string): IncomingMessage {
  return { method: "GET", url } as IncomingMessage;
}

describe("调试器路由", () => {
  it("诊断返回失败阶段与摘要", async () => {
    const failed = detail("failed", [
      stageRun("compile", "failed", { failure: { code: "COMPILE_X", message: "坏了", retryable: false } }),
    ]);
    const { res, state } = response();
    await handleRequest(
      request("/api/runs/run-test/diagnosis"),
      res,
      context(fakeSource("run", failed), fakeSource("fixture", failed))
    );
    const body = JSON.parse(state.body) as { status: string; summary: string; findings: Array<{ code: string }> };
    expect(state.status).toBe(200);
    expect(body.status).toBe("failed");
    expect(body.summary).toContain("错误");
    expect(body.findings[0]?.code).toBe("failed-stage");
  });

  it("诊断走 source=fixture 时换来源", async () => {
    const clean = detail("completed", [stageRun("compile", "succeeded", { outputRef: ref })]);
    const { res, state } = response();
    await handleRequest(
      request("/api/runs/run-test/diagnosis?source=fixture"),
      res,
      context(fakeSource("run", detail("failed", [])), fakeSource("fixture", clean))
    );
    expect((JSON.parse(state.body) as { status: string }).status).toBe("completed");
  });

  it("fixture 编辑记录为空", async () => {
    const clean = detail("completed", []);
    const { res, state } = response();
    await handleRequest(
      request("/api/runs/run-test/edits?source=fixture"),
      res,
      context(fakeSource("run", clean), fakeSource("fixture", clean))
    );
    expect(state.status).toBe(200);
    expect(JSON.parse(state.body)).toEqual([]);
  });

  it("非法 runId 返回 400", async () => {
    const clean = detail("completed", []);
    const { res } = response();
    await expect(
      handleRequest(
        request("/api/runs/..%2Fescape/diagnosis"),
        res,
        context(fakeSource("run", clean), fakeSource("fixture", clean))
      )
    ).rejects.toMatchObject({ status: 400 });
  });
});
