# @aniany/player-mobile —— Skia 水平切片

这不是产品播放器，是**验证第二阶段能不能开工的最小切片**：把 `playable` 交给 `@aniany/runtime`，
用 Skia 把 `FramePlan` 画出来，专门回答四个会决定工期的问题。

```
pnpm install
pnpm mobile        # = pnpm --filter @aniany/player-mobile start
```

手机装 **Expo Go**，扫终端里的二维码（同一 Wi-Fi）。

- Expo Go 内置 `@shopify/react-native-skia@2.14`（SDK 58 自带），所以不需要 Xcode / Android Studio。
- 想用 Skia v3（包名改成 `react-native-skia`）才需要 development build，切片阶段别升。
- 没有设备时也能验证打包（Metro 的模块解析是真问题所在）：

  ```
  pnpm --filter @aniany/player-mobile bundle:ios      # 或 bundle:android
  ```

## 当前入口：WebView 播放器（Skia 版保留但不再挂载）

`App.tsx` 现在挂的是 `src/webview`（WebView）而不是 `src/player`（Skia）。原因不是性能，是**交互件**：
form、输入框、函数图上的点选/拖拽这类东西在 DOM 里是现成的，在 Skia 里每一个都要自绘 + 自己做命中 + 自己处理 IME。
画面仍然由同一份 `playable` 驱动，只是换成 Web 渲染器（`@aniany/renderer-web`），`runtime` / `contracts` / 主题一行没动。

```
apps/player-web/             网页端（demo 入口 + 内嵌入口，共用依赖）
  src/embed/main.ts          内嵌入口：PlaybackEngine + WebRenderer + rAF + 状态协议
scripts/build-webview-embed.ts   构建并把产物内联成单文件 HTML
  → apps/player-mobile/src/webview/embed-html.ts   （生成物，勿手改）
    → src/webview/WebPlayer.tsx                     RN 侧：WebView + 控件/全屏（props 与 Skia 版一致）
```

```bash
pnpm --filter @aniany/player-mobile apk:arm64       # 会先重新生成 embed 再打包（react-native-webview 是原生模块）
pnpm --filter @aniany/player-mobile webview:embed   # 只重新生成 embed-html.ts（单独调页面时用）
```

- **协议**：宿主 → 页面 `load / play / pause / seek / paused / loop`；页面 → 宿主 `ready / loaded / state（5Hz） / ended / interaction`。
  页面不画任何控件，播放/暂停/进度/全屏都在 RN 里（沿用 `src/player/Controls.tsx`）。
- **HUD 上的两个数**：`fps` 仍是 rAF 回调频率（≈ 屏幕刷新率，**看不出掉帧**）；`renderMs` 是每帧
  `renderer.render()` 的真实耗时，这才是 Web 渲染器的绘制成本，和 Skia 版每帧重渲染整棵 React 树对比看。
- **`embed vXXXX`**：构建时写进 HTML 的版本号（HTML 哈希前 8 位）。改了 `renderer-web` 却忘了重新生成 embed 时，
  这个数不会变——它就是为了让"包里还是旧播放器"这件事可见。`apk` 脚本会自动重生成，手动跑 `bundle:*` 不会。
- **字体**：embed 里没有加载 `stage-fonts.css`（那是 540 个 woff2），落到 `"AniAny Stage" → 系统字体` 兜底。
  要视觉对齐得把字体子集内联进去，这一步留到后面。
- **换回 Skia**：把 `App.tsx` / `src/screens/ExplanationScreen.tsx` 的 `./src/webview` 换成 `./src/player` 即可，
  `src/player`、`src/skia` 都还在。
- **全屏**：不在 WebView 外面套 `Modal`（Modal 会重建原生视图 → WebView 重载、播放归零）。
  `WebPlayer` 只切内部状态并回调 `onFullscreenChange`，由宿主让出布局（`App.tsx` 隐藏 tab 和底部控件 + `fill`），
  这样 WebView 实例不换、播放不中断。锁横屏仍在组件里（`expo-screen-orientation`）。
- **单独调页面**：开发时 `pnpm dev` 后开 `http://127.0.0.1:5173/embed.html`（同一个 Vite 项目的第二个入口）；
  要产物就 `pnpm --filter @aniany/player-web build:embed`，打开 `apps/player-web/dist-embed/embed.html`，
  控制台里 `__aniany.handle({ type: "load", playable })` 就能播（headless 验证也是这么跑的）。

### 逐帧差量：只写变化的部分

原来 `WebRenderer.render()` 每帧无条件遍历**全部**元素（时间轴 663 个节点 / 1077 个 DOM 元素），
写 `style.opacity`、对每个 path 做 `querySelectorAll` + 改属性——而板书课件里 **96% 的帧画面根本没变**，
变化的帧里也只有 ~5 个对象在动。现在改成三层差量：

- 相机矩阵 / 动画矩阵：值和上一帧一样就不写（`transforms` 缓存）；
- 节点属性（不透明度 / draw / dashOffset / pathD / highlight）：按 `NodeFrame` 字段比较，只处理变化的；
  退出本帧计划的节点恢复默认一次；
- 指针事件、字幕文字：同样只写变化。

同一台机器（headless Chrome，每用例独立页面、播 2 秒后取中位数）A/B：

| 用例 | 改前 | 改后 |
|---|---|---|
| 探针 | 0.39ms | 0.27ms |
| 公式覆盖 | 0.10ms | 0.08ms |
| 样板板书 | 0.52ms | 0.22ms |
| **时间轴** | **1.39ms** | **0.78ms** |
| 物理 | 1.06ms | 0.51ms |
| 函数图像 | 1.23ms | 0.52ms |

`packages/renderer-web/test/incremental.test.ts` 守住两条语义：**增量渲染与整帧重刷结果逐字节一致**
（含淡入中、高亮结束、节点退出计划这些时刻），以及**同一时刻重复渲染不产生写入**。

## 真机性能：打 release APK

Expo Go 量出来的 fps 只能当上限参考：它自带一层壳、打开着开发者工具，而且 JS 是未优化的开发包。
要判断真实帧率必须用 release 包（Hermes 预编译字节码 + R8 + 无开发开销）：

```bash
pnpm --filter @aniany/player-mobile prebuild:android   # 生成 android/，只在改依赖/配置后需要重跑（加 --clean）
pnpm --filter @aniany/player-mobile apk:arm64          # 只含 arm64-v8a，约 36MB，约 15 秒（改完代码后）
# 产物：android/app/build/outputs/apk/release/app-release.apk
adb install -r android/app/build/outputs/apk/release/app-release.apk
```

脚本里那条 `createBundleReleaseJsAndAssets --rerun-tasks` 不是冗余：RN 的打包任务只把**项目根目录下**
的 `*.ts/tsx/js/jsx` 当成输入（不含 `node_modules`、也不含 PNG），而播放器的代码在 `packages/*/src`、
参考图在 `assets/reference/*.png`——都在它的输入范围之外。少了这一步，Gradle 会认为 JS 是 up-to-date，
你改完 runtime 打出来的 APK 还是上一次的代码（已经实测过：改 `packages/runtime/src/index.ts` 后
`assembleRelease` 报 `createBundleReleaseJsAndAssets UP-TO-DATE`，APK 里的 bundle 哈希没变）。

- `android/`、`ios/` 是 `expo prebuild` 的产物，**不提交**（`.gitignore` 已排除）；改了 `app.json` 里的
  `android.package` / 权限 / 插件后要重新 prebuild。
- 首次构建 10~20 分钟（Gradle 依赖 + NDK/CMake 编译 Skia 与 RN 新架构），之后增量构建十几秒。
- `pnpm --filter @aniany/player-mobile apk` 打四种 ABI（更慢、更大），只在需要 armv7/x86 模拟器时用。
- 签名用的是 prebuild 生成的 debug keystore，只能 `adb install` / 手动侧载，不能上架。
- 本机环境：JDK 17、`platforms;android-37.0` + `build-tools;37.0.0` + `ndk;27.1.12297006`（`sdkmanager` 安装），
  `android/local.properties` 的 `sdk.dir` 指向 SDK 根目录（这个文件也在 `.gitignore` 里）。
- 看帧率：App 内 HUD 已经显示 fps / 节点数 / 解码耗时；要更细的可以用
  `adb shell dumpsys gfxinfo com.anonymous.anianymobile framestats`。

### 真机验收：WebView vs Skia 的 A/B

```bash
# 1) 打两个包（同一个 applicationId，装哪个量哪个，会互相覆盖）
pnpm --filter @aniany/player-mobile apk:arm64
EXPO_PUBLIC_RENDERER=skia pnpm --filter @aniany/player-mobile apk:arm64

# 2) 量（默认 120Hz、20 秒；期间在手机上播「时间轴」用例）
pnpm perf:device
pnpm perf:device -- --hz 60 --wait 30
```

- 头部右上角显示 `renderer:web` / `renderer:skia`——这是构建时写进包里的标记（`src/renderer-choice.generated.ts`），
  用来确认装的到底是哪一版。**不要用 `process.env` 判断**：Metro 的 babel 缓存会让环境变量失效（实测两个包打出来一模一样）。
- `perf:device` 走 `adb shell dumpsys gfxinfo <pkg> reset` → 采样 → `framestats`，把逐帧耗时算成
  超预算帧占比 + p50/p90/p95/max。**验收看这个，不看 HUD 上的 fps**（那是 rAF 回调频率，掉帧看不出来）。
  判定阈值写在脚本里：超预算帧 ≤ 5% 算通过。
- HUD 第二行的 `首帧 X ms` 是"组件挂载 → 首帧回调"，包含 WebView 初始化 + HTML 解析；
  `装载 X ms` 是页面内 load 命令到首帧，用来区分"WebView 冷启动"和"页面自己慢"。

## 作为组件嵌入

`src/player` 是一个自包含的播放器，`App.tsx` 只是它的一个演示壳（顶部两个 tab：播放器 / 解析页）。

```tsx
import { Player, type PlayerHandle } from "./src/player";

<View style={{ width: "100%", borderRadius: 12, overflow: "hidden" }}>
  <Player playable={playable} controls="overlay" ratio={16 / 9} />
</View>
```

| prop | 说明 |
|---|---|
| `playable` | playable/2 的 JSON 字符串；换字符串会重建引擎并回到起点 |
| `controls` | `none`（只要画面）/ `overlay`（首帧播放按钮 + 进度线，默认）/ `full`（再加播放、拖动、时钟） |
| `autoPlay` / `loop` / `initialTime` | 默认 `false` / `false` / `0`；`initialTime` 用来做海报帧 |
| `paused` | 宿主外部闸门（切 tab、划出视野），不改变用户的播放意图 |
| `ratio` | 画面比例；默认取 playable 的 `viewport`（课件都是 16:9）。嵌入固定版式时写死，避免容器把它拉变形 |
| `fill` | 填满父容器（不再按比例定高），全屏、自绘版式用 |
| `allowFullscreen` | 默认 `true`：全屏按钮进入时锁横屏，退出恢复竖屏；`ref` 上也有 `enterFullscreen / exitFullscreen` |
| `muted` | 静音旁白（字幕照常显示） |
| `themeId` / `opacityMode` | 覆盖 playable 自带主题；组不透明度语义（默认 `layer`，与 Web 一致） |
| `onEnded` | 播完回调（不循环时） |
| `overlay` | `(state) => ReactNode`，画在舞台里的附加层（HUD、参考图对照） |
| `ref` | `play / pause / toggle / seek / replay`，给「点题目里的播放按钮」这类宿主控制用 |

**比例由播放器自己定**：默认 `width: 100%` + `aspectRatio`（playable 的 viewport），竖屏也是同一个比例，
宿主不需要再套 `aspectRatio`；想让画面填满父容器（全屏、自绘版式）传 `fill`。
画面在框内等比居中（`fitViewport`），letterbox 用主题的画布底色。

**交互**：画面上的点击走共享的 `hitTest` 展开标注（`usePlayback.tap`），与播放按钮互不抢手势。
没有在播时，覆盖层整块可点（第一下就是播放）。全屏是一个 `Modal`：进入锁横屏，退出锁回竖屏
（`expo-screen-orientation`，Expo Go 自带），组件卸载时也会把方向还回去。

## 旁白配音

```
pnpm mobile:audio
```

每节课合成**一条音轨**：单句语音按 `at` 放到时间轴上，长度与字幕槽不一致时用 `atempo` 拉到槽长，
超出课程总长的部分补静音（ffmpeg）。产物在 `assets/audio/lessons/<documentId>.mp3`，
两端共用（移动端 `require`、Web `?url`），映射键是 playable 的 `documentId`。

- 播放端只有一个 `Audio` 元素、每节课只设一次 `src`：暂停 / 拖动 / 倍速都跟播放头对齐
  （漂移 >200ms 纠一次），不再有换句换源和“播完重播”的问题。
- iOS 静音开关默认会把播放静掉，`setAudioModeAsync({ playsInSilentMode: true })` 显式打开。
- 单句缓存放在 `.cache/audio/`（不提交）；改旁白后重跑即可，旧的音轨会自动清掉。
- 时间轴仍是 `220ms/字` 的估算，音轨按槽长拉伸来对齐；要让画面跟着真实语速走，得把 TTS 时长
  注入 compile（另一件事）。

## 屏幕上是什么

顶部 tab 切换「播放器」与「解析页（嵌入示例）」；播放器页底部：用例横滑（探针 / 公式覆盖 / 样板板书 /
四节历史课件）、不透明度语义、参考图叠加。

### 探针

| 区块 | 在验证什么 | 怎么判读 |
|---|---|---|
| ① 公式 | 公式已经从 `image`（内联 SVG）变成 `path` | 虚线框是**排版测量盒**。字形必须完整、落在框内；和参考图叠起来应当几乎重合 |
| ② 中文 + 西文 | 编译期字宽表 vs 真机字体 | 虚线框 = `measureText` 算出的宽度。中文（全角 1em）应当贴合；**西文如果不贴合，就必须打包 Geist Mono** |
| ③ draw 0 / 0.5 / 1 | 描边画出：Skia 用 path 裁剪，不是虚线模拟 | 灰线是完整路径（幽灵线），蓝色是当前进度。0 应当是空的，0.5 应当走到一半且断口干净 |
| ④ 组不透明度 0.5 | `saveLayer` vs 逐叶相乘 | 左边是 0.5 的组、右边是不透明对照组。切开关看**两个圆的重叠处**：整组合成时重叠处只混一次色，逐叶相乘时会明显变深 |

### 公式覆盖

12 行、覆盖 22 种写法：分式 / dfrac、根式（套分式）、矩阵、方程组、求和与积分、上划线 / 下括号、
伸缩括号、绝对值与集合、化学式、长箭头 / 度数 / 单位。每行右侧标注这行是 `path` 还是 `image 兜底`。

最后两行是**有意的兜底**：`\text{中文}`（真实文字）和 `\boxed` / `\cancel` / `\color`（自带样式）。
它们不能压平成 path（会丢文字或颜色），走 Skia 的 SVG 模块渲染，颜色由 `currentColor` 换成主题色。

### 样板板书

切片自带的最小推导（`compileDocument` → `playable`，1920×1080），验证整条链路：布局矩阵、逐 term 出现、字幕。

### 历史课件

`pnpm mobile:history` 从 `ai-runs/` 里挑四节真实运行现算出来（不调用模型）：

| 用例 | 内容 | 规模 |
|---|---|---|
| 函数图像 | 正弦曲线 / 坐标轴 / 端点 | 491 节点 |
| 时间轴 | 结构化版式 / 卡片 | 663 节点 |
| 物理综合 | 受力图 + 电路图 | 355 节点 |
| 推导板书 | 解方程 / 逐项推导 | 40 节点 |

时间轴和物理两节大量用渐变（30 / 16 处）和阴影（47 / 26 处），是检验卡片质感的主要样本。
参考图取「最后一幕 90%」处的 Web 渲染。

## 已实现 / 未实现

已实现：填充、描边（宽度/虚线/偏移）、渐变（按包围盒自上而下）、阴影（`DropShadow`，σ = CSS blur/2）、
文字（SkParagraph 字体回退、字重、下划线、文字阴影、标题分隔线）、路径裁剪画出（`start/end`）、
组不透明度（saveLayer）、相机、字幕、内联 SVG 兜底、点按展开交互。

未实现（`src/skia/preflight.ts` 会显示在 HUD 上）：

- 位图资产（`assetRef` 不是内联 SVG）：当前链路没有，出现会报出来；
- `text` / `image` 上的 clip（没有可用几何，只能不裁剪）；
- 阴影与描边的**叠加方式**是近似：Web 对整元素做 `drop-shadow`，这里只对填充层做一次（避免填充+描边各画一次影）。

## 关于性能

每帧用 `requestAnimationFrame` 触发一次 React 重渲染，HUD 上有 fps 和节点数。这是**故意**的：
先量出「朴素实现」的真实开销，再决定要不要上 `useDerivedValue` / Reanimated 把属性更新挪出 React。
探针 60 节点、时间轴 663 节点；如果低端 Android 上掉帧，问题在重渲染（每帧整棵树 diff）而不是 Skia 绘制。

## 产物从哪来

```
pnpm mobile:probe     # 探针 / 公式覆盖 / 样板板书
pnpm mobile:history   # 四节历史课件（现算 ai-runs，不调用模型）
```

都会重新生成对应的 `src/fixtures/*.ts`（文件头写了"勿手改"）和 `assets/reference/*.png`
（同一份 playable 用 **Web 渲染器** 截的参考图，手机上以 55% 叠在画面上对比）。

探针里的公式 path 来自 `mathjaxTypesetter`、文本框宽度来自 `measureText`，都是产品链路的同一份代码，
不是手抄的数字；这也是为什么它值得用脚本生成。

## 目录

```
App.tsx                    演示壳：用例切换 + 调试开关
src/player/                可嵌入的播放器（组件 + 状态 + 控件 + 适配计算）
src/screens/               解析页示例（把播放器嵌进滚动内容）
src/fixtures/              生成物：playable 字符串
src/skia/backend.tsx       内核树 + FramePlan → Skia 元素（薄层）
src/skia/narration.tsx     字幕（屏幕空间）
src/skia/preflight.ts      扫一遍内核树，报"还没实现"的特性
src/theme.ts               主题 token（共享）+ 原生字体栈（本端）
metro.config.js            pnpm workspace 的解析配置
```

## 下一步该看什么

1. 历史课件是否「看起来和 Web 差不多」：卡片渐变、阴影、标题分隔线、字幕；
2. ② 的西文宽度是否贴合虚线框 → 决定要不要打包 Geist Mono；
3. ① 的公式在 Skia 上有没有缺字/错位 → 决定 `typeset` 压平是否需要处理更多 MathJax 语法；
4. ④ 的重叠处差异有多大 → 决定 `FramePlan` 是否要区分「组不透明度」和「叶不透明度」两种语义；
   公式覆盖页里 `\boxed` / `\cancel` / `\text{中文}` 三行的 SVG 兜底是否与参考图一致；
5. 时间轴页的 fps 与解码耗时（HUD）→ 决定要不要先做重渲染优化和 `decodePlayable` 的缓存/跳过校验。
