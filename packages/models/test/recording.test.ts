import { describe, expect, it } from "vitest";
import { z } from "zod";
import { RecordingChatModel, ReplayChatModel, RecordingVisionModel, ReplayVisionModel, ScriptedChatModel, ScriptedVisionModel } from "../src/index";

const schema = z.object({ n: z.number() });

describe("模型录制与回放", () => {
  it("录制 chat 响应后回放一致", async () => {
    const inner = new ScriptedChatModel("fake", () => ({ n: 42 }));
    const recording = new RecordingChatModel(inner);
    await recording.generate({ user: "hi", schema });
    expect(recording.calls).toHaveLength(1);

    const replay = new ReplayChatModel(recording.calls);
    const result = await replay.generate({ user: "anything" });
    expect(result.parsed).toEqual({ n: 42 });
  });

  it("录制 vision 响应后回放一致", async () => {
    const inner = new ScriptedVisionModel("fake-vision", () => ({ description: "图" }));
    const recording = new RecordingVisionModel(inner);
    await recording.read({ image: { url: "http://x/y.png" }, prompt: "读图" });

    const replay = new ReplayVisionModel(recording.calls);
    const result = await replay.read({ image: { url: "http://x/y.png" }, prompt: "读图" });
    expect(result.parsed).toEqual({ description: "图" });
  });

  it("回放耗尽抛错", async () => {
    const replay = new ReplayChatModel([]);
    await expect(replay.generate({ user: "hi" })).rejects.toThrow(/REPLAY_EXHAUSTED/);
  });
});
