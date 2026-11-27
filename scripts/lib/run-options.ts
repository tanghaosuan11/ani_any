import type { PracticePolicy } from "@aniany/contracts";

/** 生成入口的练习策略参数：--practice=off|match|drag|text（auto/on 等同默认）。 */
export interface ParsedPracticeArgs {
  practice?: PracticePolicy;
  /** 覆盖 DirectionPolicy.objectScenes：优先尝试通用物体场景。 */
  objects?: boolean;
  args: string[];
}

/** 取一个带值参数，同时支持 `--name value` 与 `--name=value`。 */
export function parseOption(args: string[], name: string): { value?: string; rest: string[] } {
  const rest: string[] = [];
  let value: string | undefined;
  for (let index = 0; index < args.length; index++) {
    const arg = args[index]!;
    if (arg === name) {
      value = args[index + 1];
      if (value !== undefined) index++;
      continue;
    }
    if (arg.startsWith(`${name}=`)) {
      value = arg.slice(name.length + 1);
      continue;
    }
    rest.push(arg);
  }
  return { ...(value !== undefined ? { value } : {}), rest };
}

export function parsePracticeArgs(args: string[]): ParsedPracticeArgs {
  const rest: string[] = [];
  let practice: PracticePolicy | undefined;
  let objects: boolean | undefined;
  for (let index = 0; index < args.length; index++) {
    const arg = args[index]!;
    if (arg === "--objects") {
      objects = true;
      continue;
    }
    if (arg === "--no-objects") {
      objects = false;
      continue;
    }
    let value: string | undefined;
    if (arg === "--practice") value = args[++index];
    else if (arg.startsWith("--practice=")) value = arg.slice("--practice=".length);
    else {
      rest.push(arg);
      continue;
    }
    if (!value) throw new Error("--practice 需要 off|match|drag|text");
    if (value === "off") practice = { choice: "off", fill: "off", assignment: "off", text: "off" };
    else if (value === "match") practice = { choice: "auto", fill: "auto", assignment: "match" };
    else if (value === "drag") practice = { choice: "auto", fill: "auto", assignment: "drag" };
    else if (value === "text") practice = { choice: "auto", fill: "auto", assignment: "off", text: "auto" };
    else if (value === "auto" || value === "on") practice = { choice: "auto", fill: "auto", assignment: "match" };
    else throw new Error(`未知 practice：${value}（off|match|drag|text）`);
  }
  return { ...(practice ? { practice } : {}), ...(objects !== undefined ? { objects } : {}), args: rest };
}
