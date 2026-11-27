import { useEffect, useState } from "react";
import { ChevronDownIcon, ChevronRightIcon } from "lucide-react";
import { interactionRows, type InteractionRow } from "@aniany/debug-core";
import { Button } from "@/components/ui/button";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { DebuggerPlayer, formatClock } from "../debugger-player";
import { cn } from "@/lib/utils";
import { Muted } from "./common";

/** 交互状态只能轮询：runtime 没有订阅，500ms 与节点表可见性同一节奏。 */
export function InteractionsTab({ player, onSelectNode }: { player: DebuggerPlayer; onSelectNode?(nodeId: string): void }) {
  const [, setTick] = useState(0);
  const [openId, setOpenId] = useState<string | undefined>(undefined);
  const engine = player.currentEngine;

  useEffect(() => {
    const timer = setInterval(() => setTick((tick) => tick + 1), 500);
    return () => clearInterval(timer);
  }, []);

  if (!engine) return <Muted>没有可播放产物。</Muted>;

  const rows = interactionRows(engine);
  if (rows.length === 0) return <Muted>这次 compile 没有交互。</Muted>;

  const events = [...player.interactions].slice(-10).reverse();

  return (
    <div className="flex flex-col">
      <div className="flex items-center justify-between gap-2 py-1 text-[11px] text-muted-foreground">
        <span>共 {rows.length} 个 · 点 id 看 payload，「定位」跳到交互时刻</span>
        <Button
          size="sm"
          variant="ghost"
          className="h-6 px-2 text-[11px]"
          onClick={() => {
            player.resetInteractions();
            setTick((tick) => tick + 1);
          }}
        >
          重置交互
        </Button>
      </div>
      <Table>
        <TableHeader>
          <TableRow>
            <TableHead>id</TableHead>
            <TableHead>类型</TableHead>
            <TableHead>时刻</TableHead>
            <TableHead>状态</TableHead>
            <TableHead>操作</TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          {rows.map((row) => {
            const at = row.at;
            const trigger = row.trigger;
            return (
              <RowView
                key={`${row.kind}:${row.id}`}
                row={row}
                open={openId === row.id}
                onToggle={() => setOpenId((current) => (current === row.id ? undefined : row.id))}
                {...(at === undefined ? {} : { onSeek: () => player.seekTo(at) })}
                {...(trigger && onSelectNode ? { onSelectNode: () => onSelectNode(trigger) } : {})}
              />
            );
          })}
        </TableBody>
      </Table>
      {events.length > 0 ? (
        <>
          <div className="pt-2 pb-1 text-[11px] font-medium text-muted-foreground">最近提交（{events.length}）</div>
          <div className="flex flex-col gap-0.5">
            {events.map((event) => (
              <div key={`${event.at}-${event.id}`} className="flex items-center gap-2 text-[10.5px]">
                <span className="w-11 shrink-0 font-mono text-muted-foreground tabular-nums">
                  {(event.at / 1000).toFixed(1)}s
                </span>
                <span className="font-mono text-muted-foreground">{event.id}</span>
                <span className="text-muted-foreground">{event.kind}</span>
                {event.correct !== undefined ? (
                  <span className={event.correct ? "text-emerald-700" : "text-red-600"}>{event.correct ? "正确" : "错误"}</span>
                ) : null}
                {event.detail ? (
                  <span className="truncate text-muted-foreground" title={event.detail}>
                    {event.detail}
                  </span>
                ) : null}
              </div>
            ))}
          </div>
        </>
      ) : null}
    </div>
  );
}

function RowView({
  row,
  open,
  onToggle,
  onSeek,
  onSelectNode,
}: {
  row: InteractionRow;
  open: boolean;
  onToggle(): void;
  onSeek?: () => void;
  onSelectNode?: () => void;
}) {
  return (
    <>
      <TableRow>
        <TableCell className="font-mono text-[11px] text-muted-foreground">
          <button className="inline-flex cursor-pointer items-center gap-0.5 hover:text-foreground" onClick={onToggle} title="查看 payload">
            {open ? <ChevronDownIcon className="size-3" /> : <ChevronRightIcon className="size-3" />}
            {row.id}
          </button>
        </TableCell>
        <TableCell className="text-[11px]">{row.kind}</TableCell>
        <TableCell className="text-[11px] tabular-nums">{row.at === undefined ? "—" : formatClock(row.at)}</TableCell>
        <TableCell className={cn("text-[11px]", row.tone === "ok" && "text-emerald-700", row.tone === "err" && "text-red-600")}>
          {row.state}
        </TableCell>
        <TableCell>
          <div className="flex gap-1">
            {onSeek ? (
              <Button size="sm" variant="ghost" className="h-5 px-1 text-[10px] text-muted-foreground" onClick={onSeek}>
                定位
              </Button>
            ) : null}
            {onSelectNode ? (
              <Button size="sm" variant="ghost" className="h-5 px-1 text-[10px] text-muted-foreground" onClick={onSelectNode}>
                触发节点
              </Button>
            ) : null}
          </div>
        </TableCell>
      </TableRow>
      {open ? (
        <TableRow>
          <TableCell colSpan={5} className="bg-muted/30">
            <pre className="overflow-auto p-1 font-mono text-[10.5px] leading-relaxed text-muted-foreground">
              {JSON.stringify(row.payload, null, 1)}
            </pre>
          </TableCell>
        </TableRow>
      ) : null}
    </>
  );
}
