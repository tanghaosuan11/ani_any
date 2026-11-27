import { mkdtemp, rm } from "node:fs/promises";
import { readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { ScriptedChatModel } from "@aniany/models";
import { FileBuildSnapshotStore, FilePlayableStore, FilePublicationStore } from "@aniany/pipeline";
import { generatePlayable } from "../scripts/lib/generate-playable";
import { profileFor } from "../scripts/lib/profiles";

const extraction = {
  concepts: [{ id: "c1", term: "大气散射" }],
  claims: [
    {
      id: "claim-1",
      text: "短波更容易被大气散射",
      evidenceRefs: [],
      confidence: "high",
      verification: "verified",
      modality: "text",
    },
  ],
  relations: [],
  uncertainties: [],
  frame: { intent: "why", contentKind: "narrative", audience: { language: "zh" }, depth: "standard" },
  conclusion: { answer: "大气散射", explanation: ["短波更容易被散射"], confidence: "high" },
};

describe("Authoring → Build 生成", () => {
  it("产出并发布可追溯的 Playable", async () => {
    const baseDir = await mkdtemp(join(tmpdir(), "aniany-generate-"));
    try {
      const base = profileFor("general");
      const profile = { ...base, scenario: false, derivation: false, flow: false, deferred: [] };
      const chat = new ScriptedChatModel("fake", () => extraction);
      const result = await generatePlayable(
        { question: "为什么天空是蓝色的？", budget: { maxTokens: 100000 } },
        {
          baseDir,
          models: { chat, label: "fake" },
          resolveProfile: async () => ({ profile, decision: { domain: "general", source: "fallback" } }),
        }
      );

      expect(result.buildId).toBeDefined();
      expect(result.playableId).toBeDefined();
      expect(result.buildError).toBeUndefined();
      expect(result.stages.map((stage) => stage.stageId)).toEqual(
        expect.arrayContaining(["knowledge", "lesson-script", "staging", "compile", "coverage"])
      );

      const runDir = join(baseDir, result.runId);
      expect(await new FileBuildSnapshotStore(runDir).get(result.buildId!)).toBeDefined();
      expect(await new FilePlayableStore(runDir).get(result.playableId!)).toBeDefined();
      expect((await new FilePublicationStore(runDir).current(result.runId))?.playableId).toBe(result.playableId);
      const meta = JSON.parse(readFileSync(join(runDir, "meta.json"), "utf-8")) as { knowledgeConcepts?: number };
      expect(meta.knowledgeConcepts).toBe(3);
    } finally {
      await rm(baseDir, { recursive: true, force: true });
    }
  });

  it("显式 legacy 仍走 direction + composition", async () => {
    const baseDir = await mkdtemp(join(tmpdir(), "aniany-generate-"));
    try {
      const base = profileFor("general");
      const profile = { ...base, scenario: false, derivation: false, flow: false, deferred: [] };
      const chat = new ScriptedChatModel("fake", () => extraction);
      const result = await generatePlayable(
        { question: "为什么天空是蓝色的？", stagingMode: "legacy" },
        {
          baseDir,
          models: { chat, label: "fake" },
          resolveProfile: async () => ({ profile, decision: { domain: "general", source: "fallback" } }),
        }
      );
      const stages = result.stages.map((stage) => stage.stageId);
      expect(stages).toEqual(expect.arrayContaining(["direction", "composition", "compile", "coverage"]));
      expect(stages).not.toContain("staging");
    } finally {
      await rm(baseDir, { recursive: true, force: true });
    }
  });

  it("文档输入生成单集并记录策略", async () => {
    const baseDir = await mkdtemp(join(tmpdir(), "aniany-generate-"));
    try {
      const base = profileFor("general");
      const profile = { ...base, scenario: false, derivation: false, flow: false, deferred: [] };
      const prompts: string[] = [];
      const chat = new ScriptedChatModel("fake", (request) => {
        prompts.push(request.user);
        return extraction;
      });
      const result = await generatePlayable(
        { document: { id: "doc-test", title: "供需.md", text: "# 供需\n\n价格上涨时，需求量通常下降。", format: "markdown" } },
        {
          baseDir,
          models: { chat, label: "fake" },
          resolveProfile: async () => ({ profile, decision: { domain: "general", source: "fallback" } }),
        }
      );

      expect(prompts.some((prompt) => prompt.includes("doc-test-p"))).toBe(true);
      const meta = JSON.parse(readFileSync(join(baseDir, result.runId, "meta.json"), "utf-8")) as { question: string; knowledgeConcepts?: number };
      expect(meta.question).toBe("供需.md");
      expect(meta.knowledgeConcepts).toBe(3);
      expect(result.playable).toContain("timeline");
    } finally {
      await rm(baseDir, { recursive: true, force: true });
    }
  });

  it("mixed 同时返回回答与动画", async () => {
    const baseDir = await mkdtemp(join(tmpdir(), "aniany-generate-"));
    try {
      const base = profileFor("general");
      const profile = { ...base, scenario: false, derivation: false, flow: false, deferred: [] };
      const chat = new ScriptedChatModel("fake", () => extraction);
      const result = await generatePlayable(
        { question: "为什么天空是蓝色的？", mixed: true },
        {
          baseDir,
          models: { chat, label: "fake" },
          resolveProfile: async () => ({ profile, decision: { domain: "general", source: "fallback" } }),
        }
      );

      expect(result.answer).toBeDefined();
      expect(result.playable).toContain("timeline");
      const meta = JSON.parse(readFileSync(join(baseDir, result.runId, "meta.json"), "utf-8")) as { kind?: string };
      expect(meta.kind).toBe("mixed");
    } finally {
      await rm(baseDir, { recursive: true, force: true });
    }
  });
});
