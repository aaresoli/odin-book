/**
 * Controllable EventSource double. Installed globally in tests (jsdom has none); inspect
 * `FakeEventSource.instances` and drive it with `emit`, `fail` and `open`.
 */
export class FakeEventSource {
  static readonly CONNECTING = 0;
  static readonly OPEN = 1;
  static readonly CLOSED = 2;
  static instances: FakeEventSource[] = [];

  readonly url: string;
  readyState = FakeEventSource.CONNECTING;
  onerror: ((event: Event) => void) | null = null;
  private listeners = new Map<string, Set<(event: MessageEvent) => void>>();

  constructor(url: string) {
    this.url = url;
    FakeEventSource.instances.push(this);
  }

  static reset(): void {
    FakeEventSource.instances = [];
  }

  static get open(): FakeEventSource[] {
    return FakeEventSource.instances.filter((source) => source.readyState !== FakeEventSource.CLOSED);
  }

  static latest(): FakeEventSource | undefined {
    return FakeEventSource.instances[FakeEventSource.instances.length - 1];
  }

  addEventListener(type: string, listener: (event: MessageEvent) => void): void {
    let set = this.listeners.get(type);
    if (!set) {
      set = new Set();
      this.listeners.set(type, set);
    }
    set.add(listener);
  }

  removeEventListener(type: string, listener: (event: MessageEvent) => void): void {
    this.listeners.get(type)?.delete(listener);
  }

  close(): void {
    this.readyState = FakeEventSource.CLOSED;
  }

  /** Server sends `event` with a JSON payload. */
  emit(type: string, payload: unknown = {}): void {
    if (this.readyState === FakeEventSource.CLOSED) return;
    if (type === "connected") this.readyState = FakeEventSource.OPEN;
    const event = new MessageEvent(type, { data: JSON.stringify(payload) });
    for (const listener of [...(this.listeners.get(type) ?? [])]) listener(event);
  }

  /** The stream opens and the server greets the user. */
  connect(userId = "user"): void {
    this.emit("connected", { userId });
  }

  /** Connection dropped / rejected. */
  fail(): void {
    this.onerror?.(new Event("error"));
  }
}
