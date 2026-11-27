import { afterEach, describe, expect, it, vi } from "vitest";
import { resolveTencentTtsConfig, splitTencentText, synthesizeTencent } from "../scripts/lib/tencent-tts";

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("腾讯云 TTS 文本切分", () => {
  it("短句保持原样", () => {
    expect(splitTencentText("你好世界")).toEqual(["你好世界"]);
  });

  it("长句按 150 字切分", () => {
    const text = "啊".repeat(400);
    const chunks = splitTencentText(text);
    expect(chunks.every((chunk) => chunk.length <= 150)).toBe(true);
    expect(chunks.join("")).toBe(text);
  });

  it("优先在句号处断开", () => {
    const text = `${"甲".repeat(100)}。${"乙".repeat(100)}。`;
    expect(splitTencentText(text)).toEqual([`${"甲".repeat(100)}。`, `${"乙".repeat(100)}。`]);
  });

  it("缺密钥时报配置错误", () => {
    expect(() => resolveTencentTtsConfig({})).toThrow(/TENCENT_TTS_SECRET_ID/);
  });

  it("请求带 TC3 签名并解码音频", async () => {
    let captured: { url: string; init: RequestInit } | undefined;
    vi.stubGlobal(
      "fetch",
      vi.fn(async (url: string, init: RequestInit) => {
        captured = { url, init };
        return new Response(JSON.stringify({ Response: { Audio: Buffer.from("audio").toString("base64") } }), { status: 200 });
      })
    );
    const audio = await synthesizeTencent("你好", {
      secretId: "secret-id",
      secretKey: "secret-key",
      region: "ap-guangzhou",
      voiceType: 101026,
      sampleRate: 16000,
      speed: 0,
      volume: 0,
    });
    expect(audio.toString()).toBe("audio");
    expect(captured?.url).toBe("https://tts.tencentcloudapi.com");
    const headers = captured?.init.headers as Record<string, string>;
    expect(headers.Authorization).toMatch(/^TC3-HMAC-SHA256 Credential=secret-id\//);
    expect(headers.Authorization).toContain("SignedHeaders=content-type;host;x-tc-action");
    expect(captured?.init.body).toContain('"Text":"你好"');
  });
});
