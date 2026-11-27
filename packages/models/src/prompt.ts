import { createHash } from "node:crypto";

/** 版本化提示词：version = hash(id + system + template)，改内容即失效缓存与回放。 */

function sha256(s: string): string {
  return createHash("sha256").update(s).digest("hex");
}

export interface PromptTemplate {
  readonly id: string;
  readonly version: string;
  readonly system: string;
  readonly template: string;
  /** 用占位符 {key} 填充模板，产出最终消息。 */
  render(vars: Record<string, unknown>): { system: string; user: string };
}

/** template 用 `{key}` 占位。 */
export function definePrompt(id: string, system: string, template: string): PromptTemplate {
  const version = sha256(`${id}\n${system}\n${template}`).slice(0, 12);
  return {
    id,
    version,
    system,
    template,
    render(vars) {
      let user = template;
      for (const [key, value] of Object.entries(vars)) {
        user = user.replaceAll(`{${key}}`, String(value));
      }
      return { system, user };
    },
  };
}
