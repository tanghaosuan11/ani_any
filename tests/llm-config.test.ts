import { describe, expect, it } from "vitest";
import { createRuntimeModels } from "../scripts/lib/llm";

describe("运行时模型装配（库，不是自研客户端）", () => {
  it("有 API key 时走 AI SDK 工厂", () => {
    const models = createRuntimeModels({
      ANIANY_API_KEY: "sk-test",
      ANIANY_MODEL: "gpt-test",
      ANIANY_FIGURE_MODEL: "figure-test",
    } as NodeJS.ProcessEnv);
    expect(models.chat.id).toBe("model.chat.ai-sdk");
    expect(models.chat.model).toBe("gpt-test");
    expect(models.figureModel?.model).toBe("figure-test");
    expect(models.label).toBe("openai-compatible/gpt-test");
  });

  it("配置 ANIANY_VISION_MODEL 时装配识图模型", () => {
    const models = createRuntimeModels({
      ANIANY_API_KEY: "sk-test",
      ANIANY_MODEL: "gpt-test",
      ANIANY_VISION_MODEL: "vision-test",
    } as NodeJS.ProcessEnv);
    expect(models.vision).toBeDefined();
    expect(models.vision?.model).toBe("vision-test");
  });
});
