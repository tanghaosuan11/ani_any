import type { IncomingMessage, ServerResponse } from "node:http";
import type { DebugEvent } from "@aniany/debug-contracts";

/**
 * 两条 SSE 通道：
 * - legacy：旧 UI 的 /api/watch 协议（build 发数字序号，build-error 发命名事件）；
 * - events：新协议的完整 DebugEvent JSON。
 */
export class EventHub {
  private readonly legacy = new Set<ServerResponse>();
  private readonly events = new Set<ServerResponse>();
  private seq = 0;

  attachLegacy(req: IncomingMessage, res: ServerResponse): void {
    res.writeHead(200, { "Content-Type": "text/event-stream", "Cache-Control": "no-cache", Connection: "keep-alive" });
    res.write(`data: ${this.seq}\n\n`);
    this.legacy.add(res);
    req.on("close", () => this.legacy.delete(res));
  }

  attach(req: IncomingMessage, res: ServerResponse): void {
    res.writeHead(200, { "Content-Type": "text/event-stream", "Cache-Control": "no-cache", Connection: "keep-alive" });
    res.write(`event: build\ndata: ${JSON.stringify({ type: "build", seq: this.seq })}\n\n`);
    this.events.add(res);
    req.on("close", () => this.events.delete(res));
  }

  publish(event: DebugEvent): void {
    if (event.type === "build") this.seq = event.seq;
    const json = JSON.stringify(event);
    for (const client of this.events) client.write(`event: ${event.type}\ndata: ${json}\n\n`);

    if (event.type === "build") {
      for (const client of this.legacy) client.write(`data: ${event.seq}\n\n`);
    } else if (event.type === "build-error") {
      const data = JSON.stringify({ message: event.message });
      for (const client of this.legacy) client.write(`event: build-error\ndata: ${data}\n\n`);
    }
  }

  closeAll(): void {
    for (const client of [...this.legacy, ...this.events]) client.end();
    this.legacy.clear();
    this.events.clear();
  }
}
