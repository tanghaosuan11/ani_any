export interface TimingStage {
  stageId: string;
  status: string;
  ms: number;
}

export interface TimingCall {
  stage: string;
  ms: number;
  ok: boolean;
  inputTokens?: number;
  outputTokens?: number;
  reasoningTokens?: number;
}

export interface Timing {
  totalMs: number;
  firstPlayableMs?: number;
  routingMs?: number;
  pipelineMs?: number;
  stages: TimingStage[];
  modelCalls: TimingCall[];
  tokens?: { input: number; output: number; reasoning: number };
}

export interface RecordedChatCall {
  request: {
    system?: string;
    user: string;
    temperature?: number;
    schema?: unknown;
  };
  result: {
    text: string;
    parsed?: unknown;
    usage?: { inputTokens?: number; outputTokens?: number; reasoningTokens?: number };
    model: string;
  };
}

export interface RecordedVisionCall {
  request: { prompt: string; image?: unknown };
  result: {
    text: string;
    parsed?: unknown;
    usage?: { inputTokens?: number; outputTokens?: number; reasoningTokens?: number };
    model: string;
  };
}

export interface Recordings {
  chat?: RecordedChatCall[];
  vision?: RecordedVisionCall[];
}
