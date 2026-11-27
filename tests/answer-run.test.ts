import { mkdtempSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { ScriptedChatModel } from "@aniany/models";
import { generateAnswer } from "../scripts/lib/answer-run";
import { listAnswerRuns, listPlayableRuns, runAccess, runDir, type RunMeta } from "../scripts/lib/run-history";
import { readRunSource } from "../scripts/lib/run-source";

const extraction = {
  concepts: [],
  claims: [
    {
      id: "c1",
      text: "价格上涨通常降低需求量",
      evidenceRefs: [],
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

function models() {
  return { chat: new ScriptedChatModel("t", () => extraction), label: "scripted" };
}

describe("answer 运行落盘", () => {
  it("问题回答写入 answer.json 与 meta", async () => {
    const base = mkdtempSync(join(tmpdir(), "aniany-answer-"));
    const result = await generateAnswer({ question: "价格和需求是什么关系？" }, { models: models(), baseDir: base });

    const answer = JSON.parse(readFileSync(join(runDir(result.runId, base), "answer.json"), "utf-8")) as { blocks: Array<{ text?: string }> };
    expect(answer.blocks[0]?.text).toBe("价格上涨通常降低需求量。");
    const meta = JSON.parse(readFileSync(join(runDir(result.runId, base), "meta.json"), "utf-8")) as RunMeta;
    expect(meta.kind).toBe("answer");
    expect(meta.question).toBe("价格和需求是什么关系？");
    expect(listAnswerRuns(base).map((run) => run.runId)).toEqual([result.runId]);
    expect(listPlayableRuns(base)).toEqual([]);
    expect(runAccess(result.runId, base)).toBeUndefined();
    const source = await readRunSource(result.runId, base);
    expect(source?.document?.text).toBeUndefined();
    expect(source?.spans[0]?.text).toBe("价格和需求是什么关系？");
  });

  it("文档总结用文档名做历史标题", async () => {
    const base = mkdtempSync(join(tmpdir(), "aniany-answer-"));
    const result = await generateAnswer(
      { document: { title: "供需.md", text: "# 供需关系\n\n价格上涨时，需求量通常下降。", format: "markdown" } },
      { models: models(), baseDir: base }
    );
    expect(result.question).toBe("供需.md");
    expect(result.answer.blocks.length).toBeGreaterThan(0);
  });

  it("空问题与空文档直接拒绝", async () => {
    const base = mkdtempSync(join(tmpdir(), "aniany-answer-"));
    await expect(generateAnswer({ question: "  ", document: { text: " \n ", format: "text" } }, { models: models(), baseDir: base })).rejects.toThrow(
      "需要提供问题或文档"
    );
  });

  it("回答失败也写失败 meta", async () => {
    const base = mkdtempSync(join(tmpdir(), "aniany-answer-"));
    const bad = { chat: new ScriptedChatModel("t", () => ({})), label: "scripted" };
    await expect(generateAnswer({ question: "什么是所有权？" }, { models: bad, baseDir: base })).rejects.toThrow("回答失败");

    const runs = listAnswerRuns(base);
    expect(runs).toHaveLength(1);
    expect(runs[0]).toMatchObject({ kind: "answer", status: "failed" });
    expect(runAccess(runs[0]!.runId, base)).toBeUndefined();
  });
});
