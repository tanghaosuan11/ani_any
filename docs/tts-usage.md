# 腾讯云语音合成接入

`pnpm mobile:audio` 现在支持 `edge` 和 `tencent` 两个 provider；不填 `TTS_PROVIDER` 时，有腾讯密钥就用腾讯，否则回退 `edge`。

## 1. 控制台准备

1. 开通「语音合成」，在控制台领取基础/精品音色免费资源包。
2. 在「访问管理 → API 密钥管理」创建 SecretId / SecretKey。建议用子账号，只授予 `QcloudTTSFullAccess`。
3. 确认语音合成服务已开通；未开通时接口会返回 `UnsupportedOperation.ServerNotOpen`。

免费资源包是**一次性 800 万字符**，领取后 3 个月内有效；只适用于通用语音合成接口，不适用于长文本接口。

## 2. 配置 `.env`

```dotenv
TTS_PROVIDER=tencent
TENCENT_TTS_SECRET_ID=你的SecretId
TENCENT_TTS_SECRET_KEY=你的SecretKey
TENCENT_TTS_REGION=ap-guangzhou
TENCENT_TTS_VOICE_TYPE=101026
TENCENT_TTS_SAMPLE_RATE=16000
TENCENT_TTS_SPEED=0
TENCENT_TTS_VOLUME=0
```

音色可选：

| VoiceType | 名称 | 类型 |
|---|---|---|
| `101026` | 智希 | 精品音色，通用女声（默认） |
| `101027` | 智梅 | 精品音色，通用女声 |
| `101001` | 智瑜 | 精品音色，情感女声 |
| `101021` | 智瑞 | 精品音色，新闻男声 |
| `101011` | 智燕 | 精品音色，新闻女声 |

`.env` 已在 `.gitignore` 里，不要提交密钥。Vite dev server 启动时读取 `.env`；改了密钥或音色要重启 `pnpm dev`。

## 3. 先验证一句

```bash
pnpm tts:check "这是一段腾讯云语音合成测试。"
```

成功时输出类似：

```text
ok · 音色 101026 · 20480 bytes · 2.31 s
试听：/.../.cache/audio/tts-check.mp3
```

失败时常见原因：

- `AuthFailure.InvalidAuthorization`：SecretId / SecretKey 或签名不对。
- `UnsupportedOperation.ServerNotOpen`：语音合成服务没开通。
- `UnsupportedOperation.NoFreeAccount`：免费资源包用尽或未领取。
- `InvalidParameterValue.VoiceType`：音色 ID 不属于当前资源包类型。

## 4. 生成整节课音轨

```bash
pnpm mobile:audio
```

它只处理两类课：

- `apps/player-web/src/demo-playable.ts` 里的内置案例；
- `apps/player-mobile/src/fixtures/{lesson,history-*}.ts` 这 5 个移动端 fixture。

每句旁白先按文本哈希缓存到 `.cache/audio/<provider>-<voice>/<sha1>.mp3`，再按时间轴拼成 `assets/audio/lessons/<documentId>.mp3`，同时更新：

- `apps/player-web/src/lesson-audio.ts`
- `apps/player-mobile/src/fixtures/audio.ts`

腾讯单次最多 150 个汉字；超过时 `scripts/lib/tencent-tts.ts` 会按句/逗号切分，逐段合成后用 ffmpeg 拼回。

## 5. AI 生成课的音频

AI 课不走 `LESSON_AUDIO` 静态表，音频写在 run 目录里：

```text
ai-runs/<runId>/audio/<narrationHash>.mp3
ai-runs/<runId>/audio/<narrationHash>.json
ai-runs/<runId>/audio/sentences/<voice>/<sentenceHash>.mp3
```

- 网页 AI 生成在 final 发布后后台合成；preview 不生成，避免增强阶段改旁白后白合成。
- CLI（`pnpm generate`）写出的 run 不主动合成，第一次在「AI 历史」打开时懒生成。
- 缓存键是「旁白时间轴 hash + 音色参数 + trackVersion」；同一 run 的同一旁白再次打开直接播，不调 TTS。
- `pnpm prune-runs` 删除整个 run 目录，音频和句子缓存一起删除；手动删 `ai-runs` 也一样。
- 播放端走 `/media/audio/<runId>/<narrationHash>.mp3`，内容寻址，可长期缓存。

注意：`[runId]/audio` 是 run 的附属产物，不要把它复制到全局缓存；否则删 run 后会出现没有归属的音频。
