import http from "node:http";
import type { AddressInfo } from "node:net";
import type { Express } from "express";

export type SseEvent = { event: string; data: unknown };

export type SseClient = {
  status: number;
  events: SseEvent[];
  raw: () => string;
  waitFor: (predicate: (event: SseEvent) => boolean, timeoutMs?: number) => Promise<SseEvent>;
  ended: Promise<void>;
  close: () => void;
};

export const listen = async (app: Express) => {
  const server = http.createServer(app);
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const { port } = server.address() as AddressInfo;
  return {
    baseUrl: `http://127.0.0.1:${port}`,
    close: () =>
      new Promise<void>((resolve) => {
        server.closeAllConnections();
        server.close(() => resolve());
      }),
  };
};

/** Minimal SSE client over node:http that records parsed events. */
export const openSse = (url: string): Promise<SseClient> =>
  new Promise((resolve, reject) => {
    const events: SseEvent[] = [];
    let buffer = "";
    let raw = "";
    const waiters = new Set<() => void>();
    let endResolve: () => void = () => undefined;
    const ended = new Promise<void>((r) => {
      endResolve = r;
    });

    const req = http.get(url, (res) => {
      res.setEncoding("utf8");
      res.on("data", (chunk: string) => {
        raw += chunk;
        buffer += chunk;
        let index: number;
        while ((index = buffer.indexOf("\n\n")) >= 0) {
          const block = buffer.slice(0, index);
          buffer = buffer.slice(index + 2);
          let event = "message";
          const data: string[] = [];
          for (const line of block.split("\n")) {
            if (line.startsWith("event: ")) event = line.slice(7);
            else if (line.startsWith("data: ")) data.push(line.slice(6));
          }
          if (data.length > 0) {
            let parsed: unknown = data.join("\n");
            try {
              parsed = JSON.parse(parsed as string);
            } catch {
              // keep string
            }
            events.push({ event, data: parsed });
            waiters.forEach((w) => w());
          }
        }
      });
      res.on("end", () => endResolve());
      res.on("close", () => endResolve());
      resolve({
        status: res.statusCode ?? 0,
        events,
        raw: () => raw,
        ended,
        close: () => req.destroy(),
        waitFor: (predicate, timeoutMs = 3_000) =>
          new Promise((resolveWait, rejectWait) => {
            const check = () => {
              const found = events.find(predicate);
              if (found) {
                waiters.delete(check);
                clearTimeout(timer);
                resolveWait(found);
              }
            };
            const timer = setTimeout(() => {
              waiters.delete(check);
              rejectWait(new Error(`Timed out waiting for SSE event; got ${JSON.stringify(events)}`));
            }, timeoutMs);
            waiters.add(check);
            check();
          }),
      });
    });
    req.on("error", (error) => {
      endResolve();
      reject(error);
    });
  });

export const waitUntil = async (predicate: () => boolean | Promise<boolean>, timeoutMs = 3_000) => {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    if (await predicate()) return;
    await new Promise((r) => setTimeout(r, 20));
  }
  throw new Error("waitUntil timed out");
};
