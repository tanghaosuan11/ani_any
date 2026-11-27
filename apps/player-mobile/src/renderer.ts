/** `EXPO_PUBLIC_RENDERER=skia` 打 Skia 版；值写进生成文件，`process.env` 走 Metro 缓存会失效。 */
export { RENDERER, RENDERER_TAG } from "./renderer-choice.generated";
