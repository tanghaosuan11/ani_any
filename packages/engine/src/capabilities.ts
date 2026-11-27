import type { ComponentSnapshot, Diagnostic } from "@aniany/contracts";

/**
 * G4 能力一致门：组件声明要用的 renderer 能力，必须是目标 profile 实现的。
 *
 * 防止「合同声明了 clip/dash/gradient、renderer 却没画」这类静默错误。
 * 能力名两种写法：profile 名（如 renderer.web）或特性名（path/clip/stroke.dash/...）。
 */

export const RENDERER_FEATURES: Record<string, ReadonlySet<string>> = {
  web: new Set([
    "path",
    "rect",
    "ellipse",
    "text",
    "image",
    "group",
    "transform",
    "clip",
    "opacity",
    "stroke.dash",
    "tween",
    "camera",
  ]),
};

export function checkComponentCapabilities(components: ComponentSnapshot): Diagnostic[] {
  const profile = components.targetProfile;
  // ComponentSnapshot 常用 "web"，组件能力里常用 "renderer.web"；归一化后比较。
  const profileKey = profile.startsWith("renderer.") ? profile.slice("renderer.".length) : profile;
  const features = RENDERER_FEATURES[profileKey];
  if (!features) {
    return [{ code: "COMPILE_CAPABILITY", severity: "error", message: `未知 targetProfile：${profile}` }];
  }

  const issues: Diagnostic[] = [];
  for (const component of components.components) {
    for (const capability of component.rendererCapabilities) {
      if (capability === profile || capability === profileKey || capability === `renderer.${profileKey}`) continue;
      if (!features.has(capability)) {
        issues.push({
          code: "COMPILE_CAPABILITY",
          severity: "error",
          message: `组件 ${component.type} 声明了 ${profile} 未实现的能力：${capability}`,
          targetRef: component.type,
        });
      }
    }
  }
  return issues;
}
