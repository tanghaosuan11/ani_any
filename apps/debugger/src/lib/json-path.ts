/** 点路径读写：`frame.intent`、`conclusion.answer`。数组下标暂不支持。 */

function segmentsOf(path: string): string[] {
  return path.split(".").filter(Boolean);
}

export function readAtPath(root: unknown, path: string): unknown {
  let current: unknown = root;
  for (const segment of segmentsOf(path)) {
    if (Array.isArray(current)) {
      const index = Number(segment);
      current = Number.isInteger(index) ? current[index] : undefined;
      continue;
    }
    if (current && typeof current === "object") {
      current = (current as Record<string, unknown>)[segment];
      continue;
    }
    return undefined;
  }
  return current;
}

export function setAtPath(root: unknown, path: string, value: unknown): unknown {
  const segments = segmentsOf(path);
  if (segments.length === 0) return root;
  const clone = structuredClone(root);
  let current: unknown = clone;
  for (let index = 0; index < segments.length - 1; index++) {
    const segment = segments[index]!;
    if (Array.isArray(current)) {
      const arrayIndex = Number(segment);
      if (!Number.isInteger(arrayIndex)) return clone;
      current = current[arrayIndex];
      continue;
    }
    if (!current || typeof current !== "object") return clone;
    current = (current as Record<string, unknown>)[segment];
  }
  const last = segments[segments.length - 1]!;
  if (Array.isArray(current)) {
    const arrayIndex = Number(last);
    if (Number.isInteger(arrayIndex)) current[arrayIndex] = value;
    return clone;
  }
  if (current && typeof current === "object") (current as Record<string, unknown>)[last] = value;
  return clone;
}

export interface PatternMatch {
  keys: Array<string | number>;
  value: unknown;
  displayPath: string;
}

/** 支持 `claims[].verification` 这类数组通配路径；`claims[2].text` 也可。 */
export function parsePattern(path: string): Array<string | number | "*"> {
  const out: Array<string | number | "*"> = [];
  for (const part of path.split(".")) {
    const match = part.match(/^([^[\]]*)((?:\[\d*\])*)$/);
    if (!match) {
      out.push(part);
      continue;
    }
    const [, name, brackets] = match;
    if (name) out.push(name);
    for (const index of (brackets ?? "").matchAll(/\[(\d*)\]/g)) {
      out.push(index[1] === "" ? "*" : Number(index[1]));
    }
  }
  return out;
}

export function expandPattern(root: unknown, pattern: string): PatternMatch[] {
  const segments = parsePattern(pattern);
  const matches: PatternMatch[] = [];
  const walk = (node: unknown, index: number, keys: Array<string | number>, display: string): void => {
    if (index === segments.length) {
      matches.push({ keys, value: node, displayPath: display });
      return;
    }
    const segment = segments[index]!;
    if (segment === "*") {
      if (!Array.isArray(node)) return;
      node.forEach((item, arrayIndex) => walk(item, index + 1, [...keys, arrayIndex], `${display}[${arrayIndex}]`));
      return;
    }
    if (Array.isArray(node)) {
      const arrayIndex = Number(segment);
      if (!Number.isInteger(arrayIndex)) return;
      walk(node[arrayIndex], index + 1, [...keys, arrayIndex], `${display}[${arrayIndex}]`);
      return;
    }
    if (node && typeof node === "object") {
      const child = (node as Record<string, unknown>)[String(segment)];
      walk(child, index + 1, [...keys, String(segment)], display ? `${display}.${segment}` : String(segment));
    }
  };
  walk(root, 0, [], "");
  return matches;
}

export function setPatternAt(root: unknown, pattern: string, matchIndex: number, value: unknown): unknown {
  const target = expandPattern(root, pattern)[matchIndex];
  if (!target || target.keys.length === 0) return root;
  const clone = structuredClone(root);
  let current: unknown = clone;
  for (const key of target.keys.slice(0, -1)) {
    if (current === null || current === undefined) return clone;
    current = (current as Record<string | number, unknown>)[key];
  }
  if (current === null || current === undefined) return clone;
  (current as Record<string | number, unknown>)[target.keys[target.keys.length - 1]!] = value;
  return clone;
}
