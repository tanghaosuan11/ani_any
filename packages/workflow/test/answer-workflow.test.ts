import { describe, expect, it } from "vitest";
import type { AnswerDocument, RunRequest } from "@aniany/contracts";
import { ScriptedChatModel } from "@aniany/models";
import { InMemoryArtifactStore, InMemoryCacheStore, InMemoryRunStore, runPipeline } from "@aniany/pipeline";
import { createAnswerWorkflow } from "../src/index";

const extraction = {
  concepts: [],
  claims: [
    {
      id: "c1",
      text: "价格上涨通常降低需求量",
      evidenceRefs: ["doc-1-p2"],
      confidence: "high",
      verification: "verified",
      modality: "text",
    },
  ],
  relations: [],
  uncertainties: [],
  frame: { intent: "summarize", contentKind: "narrative", audience: { language: "zh" }, depth: "standard", requiredCapabilities: [] },
  conclusion: { answer: "价格上涨通常降低需求量。", explanation: ["需求曲线向下倾斜。"], confidence: "medium" },
};

const runtime = () => ({
  store: new InMemoryArtifactStore(),
  runStore: new InMemoryRunStore(),
  cacheStore: new InMemoryCacheStore(),
});

const documentText = "# 供需关系\n\n价格上涨时，需求量通常下降。";

describe("answer workflow", () => {
  it("问题走 answer，不进入编译", async () => {
    const chat = new ScriptedChatModel("t", () => extraction);
    const result = await runPipeline(runtime(), createAnswerWorkflow({ chat }), {
      seed: { question: "价格和需求是什么关系？", language: "zh", mode: "answer" } satisfies RunRequest,
    });
    expect(result.manifest.status).toBe("completed");
    expect(result.outputs["answer"]).toBeDefined();
    expect(result.outputs["compile"]).toBeUndefined();
    expect(result.manifest.stageRuns.map((run) => run.stageId)).toEqual(["source", "knowledge", "answer"]);
  });

  it("文档总结带上来源引用", async () => {
    let prompt = "";
    const chat = new ScriptedChatModel("t", (request) => {
      prompt = request.user;
      return extraction;
    });
    const rt = runtime();
    const result = await runPipeline(rt, createAnswerWorkflow({ chat }), {
      seed: {
        document: { id: "doc-1", title: "经济学", text: documentText, format: "markdown" },
        language: "zh",
        mode: "summarize",
      } satisfies RunRequest,
    });
    expect(prompt).toContain("doc-1-p2");
    expect(prompt).toContain("summarize");
    const answer = (await rt.store.read(result.outputs["answer"]!)).payload as AnswerDocument;
    expect(answer.citations).toMatchObject([
      { sourceRef: "doc-1-p2", quote: "价格上涨时，需求量通常下降。", documentRef: "doc-1" },
    ]);
    expect(answer.blocks[0]).toEqual({ type: "paragraph", text: "价格上涨通常降低需求量。" });
  });
});
