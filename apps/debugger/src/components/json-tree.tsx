import { useMemo, useRef, useState } from "react";
import { cn } from "@/lib/utils";

// 大数组只渲染前 maxItems 项，防止 knowledge 这种 payload 把 DOM 撑爆。
export function JsonTree({
  value,
  openDepth = 1,
  maxItems = 100,
  focusPath,
}: {
  value: unknown;
  openDepth?: number;
  maxItems?: number;
  /** JSON 路径（如 `scenes[0].beats[2]`）：展开祖先并高亮定位，用于溯源跳转。 */
  focusPath?: string;
}) {
  const focus = useMemo(() => (focusPath ? parseJsonPath(focusPath) : undefined), [focusPath]);
  return <JsonNode value={value} depth={0} openDepth={openDepth} maxItems={maxItems} path={[]} focus={focus} />;
}

function parseJsonPath(path: string): string[] {
  return path.replace(/\[(\d+)\]/g, ".$1").split(".").filter(Boolean);
}

function isPrefix(path: readonly string[], focus: readonly string[]): boolean {
  return path.length <= focus.length && path.every((segment, index) => segment === focus[index]);
}

function JsonNode({
  nodeKey,
  value,
  depth,
  openDepth,
  maxItems,
  path,
  focus,
}: {
  nodeKey?: string;
  value: unknown;
  depth: number;
  openDepth: number;
  maxItems: number;
  path: readonly string[];
  focus?: readonly string[];
}) {
  const onFocusPath = focus ? isPrefix(path, focus) : false;
  const isTarget = focus ? onFocusPath && path.length === focus.length : false;
  const [open, setOpen] = useState(() => depth < openDepth || onFocusPath);
  const scrolledRef = useRef(false);
  const attachTarget = (el: HTMLDivElement | null): void => {
    if (!el || !isTarget || scrolledRef.current) return;
    scrolledRef.current = true;
    el.scrollIntoView({ block: "center" });
  };

  if (Array.isArray(value)) {
    return (
      <div ref={attachTarget} className={cn("json-node", isTarget && "json-focus-target")}>
        <details open={open} onToggle={(event) => setOpen(event.currentTarget.open)}>
          <Summary nodeKey={nodeKey} shape={`[${value.length}]`} />
          <div className="json-body">
            {value.slice(0, maxItems).map((item, index) => (
              <JsonNode
                key={index}
                nodeKey={String(index)}
                value={item}
                depth={depth + 1}
                openDepth={openDepth}
                maxItems={maxItems}
                path={[...path, String(index)]}
                {...(focus ? { focus } : {})}
              />
            ))}
            {value.length > maxItems && <div className="json-more">… 还有 {value.length - maxItems} 项</div>}
          </div>
        </details>
      </div>
    );
  }

  if (typeof value === "object" && value !== null) {
    const entries = Object.entries(value as Record<string, unknown>);
    return (
      <div ref={attachTarget} className={cn("json-node", isTarget && "json-focus-target")}>
        <details open={open} onToggle={(event) => setOpen(event.currentTarget.open)}>
          <Summary nodeKey={nodeKey} shape={`{${entries.length}}`} />
          <div className="json-body">
            {entries.map(([childKey, child]) => (
              <JsonNode
                key={childKey}
                nodeKey={childKey}
                value={child}
                depth={depth + 1}
                openDepth={openDepth}
                maxItems={maxItems}
                path={[...path, childKey]}
                {...(focus ? { focus } : {})}
              />
            ))}
          </div>
        </details>
      </div>
    );
  }

  return (
    <div ref={attachTarget} className={cn("json-node", isTarget && "json-focus-target")}>
      {nodeKey !== undefined && <span className="json-key">{nodeKey}: </span>}
      <LeafValue value={value} />
    </div>
  );
}

function Summary({ nodeKey, shape }: { nodeKey?: string; shape: string }) {
  return (
    <summary className="cursor-pointer text-muted-foreground hover:text-foreground">
      {nodeKey !== undefined && <span className="json-key">{nodeKey} </span>}
      <span className="json-shape">{shape}</span>
    </summary>
  );
}

function LeafValue({ value }: { value: unknown }) {
  if (typeof value === "string") {
    return <span className="json-string">{value.length > 2000 ? `"${value.slice(0, 2000)}…"` : JSON.stringify(value)}</span>;
  }
  if (typeof value === "number") return <span className="json-number">{String(value)}</span>;
  if (typeof value === "boolean") return <span className="json-bool">{String(value)}</span>;
  if (value === null) return <span className="json-null">null</span>;
  return <span className={cn("json-string")}>{String(value)}</span>;
}
