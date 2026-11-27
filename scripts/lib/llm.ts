import type { ChatModel, VisionModel } from "@aniany/models";
import { OpenAICompatibleModel, createOpenAICompatibleChatModel, createOpenRouterChatModel, createOpenRouterVisionModel } from "@aniany/models";
import { createOpenCodeGoChatModel } from "@aniany/models/opencode-go";

/** 运行时模型装配：显式 provider 优先，其次 ANIANY_API_KEY，否则读本地 OpenCode auth。 */

export interface RuntimeModels {
  chat: ChatModel;
  /** 选择题抽取用快模型：关闭思考，缩短长题的推理等待。 */
  choiceChat?: ChatModel;
  /** 识图能力；底层模型不实现 read 时缺省。 */
  vision?: VisionModel;
  /** 图规划模型；与 chat 同源，但可用 ANIANY_FIGURE_MODEL 覆盖。 */
  figureModel?: ChatModel;
  /** 情景面板模型：默认同 chat；ANIANY_SCENARIO_THINKING=disabled 可关思考做对比。 */
  scenarioChat?: ChatModel;
  label: string;
}

function visionOf(model: ChatModel): VisionModel | undefined {
  const candidate = model as ChatModel & Partial<VisionModel>;
  return typeof candidate.read === "function" ? (candidate as VisionModel) : undefined;
}

export function createRuntimeModels(env: NodeJS.ProcessEnv = process.env): RuntimeModels {
  if (env.ANIANY_PROVIDER?.toLowerCase() === "openrouter") {
    const chat = createOpenRouterChatModel({ env, temperature: 0, maxRetries: 1, promptVersion: "1" });
    let vision = visionOf(chat);
    if (!vision) {
      try {
        vision = createOpenRouterVisionModel({ env });
      } catch {
        // 没有识图凭据时保持纯文本；--audit 仍可用。
      }
    }
    return { chat, choiceChat: chat, vision, figureModel: chat, scenarioChat: chat, label: `openrouter/${chat.model}` };
  }

  const apiKey = env.ANIANY_API_KEY;
  if (apiKey) {
    const baseURL = env.ANIANY_BASE_URL ?? "https://api.openai.com/v1";
    const chatModelId = env.ANIANY_MODEL ?? "gpt-4o";
    const chat = createOpenAICompatibleChatModel({
      baseURL,
      apiKey,
      model: chatModelId,
      promptVersion: "1",
      temperature: 0,
      maxRetries: 1,
    });
    const figureModelId = env.ANIANY_FIGURE_MODEL;
    const figureModel = figureModelId
      ? createOpenAICompatibleChatModel({ baseURL, apiKey, model: figureModelId, promptVersion: "1", temperature: 0, maxRetries: 1 })
      : chat;
    const visionModelId = env.ANIANY_VISION_MODEL;
    const vision = visionModelId
      ? new OpenAICompatibleModel({ baseUrl: baseURL, apiKey, model: visionModelId, promptVersion: "1" })
      : visionOf(chat);
    return { chat, choiceChat: chat, vision, figureModel, label: `openai-compatible/${chatModelId}` };
  }

  const chat = createOpenCodeGoChatModel({ temperature: 0, maxRetries: 1, promptVersion: "1" });
  const choiceChat = createOpenCodeGoChatModel({ temperature: 0, maxRetries: 1, promptVersion: "1", thinking: "disabled" });
  const scenarioChat =
    env.ANIANY_SCENARIO_THINKING === "disabled"
      ? createOpenCodeGoChatModel({ temperature: 0, maxRetries: 1, promptVersion: "1", thinking: "disabled" })
      : chat;
  let vision = visionOf(chat);
  if (!vision) {
    try {
      vision = createOpenRouterVisionModel({ env });
    } catch {
      // 没有 OpenRouter 凭据时保持纯文本；--audit 仍可用。
    }
  }
  return { chat, choiceChat, vision, figureModel: chat, scenarioChat, label: `opencode-go/${chat.model}` };
}
