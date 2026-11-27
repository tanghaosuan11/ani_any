import { describe, expect, it } from "vitest";
import { z } from "zod";
import { ScriptedChatModel } from "@aniany/models";
import { runModelExtraction } from "../src/model-stage";

describe("model 阶段原语", () => {
  it("repair 拼进上次失败", async () => {
    let user = "";
    const chat = new ScriptedChatModel("t", (request) => {
      user = request.user;
      return { ok: true };
    });
    const schema = z.object({ ok: z.boolean() });
    const result = await runModelExtraction(chat, "system", "base", schema, {
      repair: { failure: { code: "MODEL_CONTRACT", message: "bad", retryable: false }, attempt: 1 },
    });
    expect(result.ok).toBe(true);
    expect(user).toContain("base");
    expect(user).toContain("上一次输出不合格：bad");
  });
});
