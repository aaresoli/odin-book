import type { RealtimeEventName, RealtimeEventPayloads, RealtimeTicketResponse } from "@shared/types";
import { apiFetch } from "../../shared/api/authenticatedFetch";
import { isApiError, isUnauthorizedError } from "../../shared/api/ApiError";
import { apiUrl } from "../../shared/api/config";

export type RealtimeStatus = "idle" | "connecting" | "open" | "reconnecting";

export type RealtimeHandler<E extends RealtimeEventName> = (payload: RealtimeEventPayloads[E]) => void;

/** Events the client forwards to subscribers (everything the server sends). */
export const REALTIME_EVENTS: readonly RealtimeEventName[] = [
  "connected",
  "notification",
  "message",
  "message:read",
  "message:typing",
  "presence",
  "shutdown",
];

/** Minimal EventSource surface (injectable for tests). */
export interface EventSourceLike {
  readonly readyState: number;
  addEventListener(type: string, listener: (event: MessageEvent) => void): void;
  close(): void;
  onerror: ((event: Event) => void) | null;
}

export type EventSourceFactory = (url: string) => EventSourceLike;

export interface RealtimeClientOptions {
  /** Exchanges the bearer token for a single-use stream ticket. */
  getTicket?: (signal: AbortSignal) => Promise<string>;
  createEventSource?: EventSourceFactory;
  /** Builds the stream URL for a ticket. */
  streamUrl?: (ticket: string) => string;
  /** Called with every server event. */
  onEvent: <E extends RealtimeEventName>(event: E, payload: RealtimeEventPayloads[E]) => void;
  onStatusChange?: (status: RealtimeStatus) => void;
  /** Called after a reconnect succeeds (events may have been missed meanwhile). */
  onReconnected?: () => void;
  /** The server rejected the session while fetching a ticket (401): stop; the session handles it. */
  onUnauthorized?: () => void;
  baseDelayMs?: number;
  maxDelayMs?: number;
  random?: () => number;
}

export const defaultGetTicket = async (signal: AbortSignal): Promise<string> => {
  const { ticket } = await apiFetch<RealtimeTicketResponse>("/api/realtime/ticket", { method: "POST", signal });
  return ticket;
};

export const defaultStreamUrl = (ticket: string): string =>
  apiUrl(`/api/realtime/stream?ticket=${encodeURIComponent(ticket)}`);

/**
 * One SSE connection with ticket auth (SEC-02) and reconnects (FE-17).
 *
 * Every (re)connect fetches a fresh ticket: tickets are single-use, so the browser's built-in
 * EventSource retry would only hit 401s. On any stream error (backend restart, network drop,
 * `shutdown` event) the client closes the EventSource and reconnects with jittered exponential
 * backoff ("full jitter", capped). A 401 on the ticket request stops the client.
 */
export class RealtimeClient {
  private readonly options: Required<
    Pick<RealtimeClientOptions, "getTicket" | "createEventSource" | "streamUrl" | "baseDelayMs" | "maxDelayMs" | "random">
  > &
    RealtimeClientOptions;
  private source: EventSourceLike | null = null;
  private timer: ReturnType<typeof setTimeout> | null = null;
  private ticketAbort: AbortController | null = null;
  private attempt = 0;
  private running = false;
  private hasConnected = false;
  private status: RealtimeStatus = "idle";

  constructor(options: RealtimeClientOptions) {
    // Explicit `undefined`s (e.g. optional provider props) must not override the defaults.
    const provided = Object.fromEntries(
      Object.entries(options).filter(([, value]) => value !== undefined),
    ) as RealtimeClientOptions;
    this.options = {
      getTicket: defaultGetTicket,
      createEventSource: (url) => new EventSource(url) as unknown as EventSourceLike,
      streamUrl: defaultStreamUrl,
      baseDelayMs: 1000,
      maxDelayMs: 30_000,
      random: Math.random,
      ...provided,
    };
  }

  getStatus(): RealtimeStatus {
    return this.status;
  }

  start(): void {
    if (this.running) return;
    this.running = true;
    this.attempt = 0;
    this.hasConnected = false;
    void this.connect();
  }

  stop(): void {
    this.running = false;
    this.teardown();
    this.setStatus("idle");
  }

  /** Reconnect now (e.g. the browser came back online), skipping any pending backoff. */
  reconnectNow(): void {
    if (!this.running || this.status === "open" || this.status === "connecting") return;
    this.teardown();
    this.attempt = 0;
    void this.connect();
  }

  /** Delay before the next attempt: random in [0, min(max, base·2^attempt)], at least 250 ms. */
  nextDelay(attempt: number): number {
    const ceiling = Math.min(this.options.maxDelayMs, this.options.baseDelayMs * 2 ** attempt);
    return Math.max(250, Math.round(this.options.random() * ceiling));
  }

  private setStatus(status: RealtimeStatus): void {
    if (this.status === status) return;
    this.status = status;
    this.options.onStatusChange?.(status);
  }

  private teardown(): void {
    if (this.timer) clearTimeout(this.timer);
    this.timer = null;
    this.ticketAbort?.abort();
    this.ticketAbort = null;
    if (this.source) {
      this.source.onerror = null;
      this.source.close();
      this.source = null;
    }
  }

  private scheduleReconnect(minDelayMs = 0): void {
    if (!this.running) return;
    this.teardown();
    this.setStatus("reconnecting");
    const delay = Math.max(minDelayMs, this.nextDelay(this.attempt));
    this.attempt += 1;
    this.timer = setTimeout(() => {
      this.timer = null;
      void this.connect();
    }, delay);
  }

  private async connect(): Promise<void> {
    if (!this.running) return;
    this.setStatus(this.hasConnected ? "reconnecting" : "connecting");

    const abort = new AbortController();
    this.ticketAbort = abort;
    let ticket: string;
    try {
      ticket = await this.options.getTicket(abort.signal);
    } catch (error) {
      if (abort.signal.aborted || !this.running) return;
      if (isUnauthorizedError(error)) {
        this.stop();
        this.options.onUnauthorized?.();
        return;
      }
      const retryAfterMs = isApiError(error) && error.retryAfter ? error.retryAfter * 1000 : 0;
      this.scheduleReconnect(retryAfterMs);
      return;
    }
    if (abort.signal.aborted || !this.running) return;
    this.ticketAbort = null;

    const source = this.options.createEventSource(this.options.streamUrl(ticket));
    this.source = source;

    for (const name of REALTIME_EVENTS) {
      source.addEventListener(name, (event: MessageEvent) => {
        if (this.source !== source) return;
        let payload: unknown = {};
        try {
          payload = event.data ? JSON.parse(event.data as string) : {};
        } catch {
          return;
        }
        if (name === "connected") {
          const reconnected = this.hasConnected;
          this.hasConnected = true;
          this.attempt = 0;
          this.setStatus("open");
          if (reconnected) this.options.onReconnected?.();
        }
        this.options.onEvent(name, payload as RealtimeEventPayloads[typeof name]);
        // The server is going away (deploy/restart): reconnect with a fresh ticket shortly.
        if (name === "shutdown") this.scheduleReconnect(1000);
      });
    }

    source.onerror = () => {
      if (this.source !== source) return;
      this.scheduleReconnect();
    };
  }
}
