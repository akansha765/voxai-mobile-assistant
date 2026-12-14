import { parseServerMessage, type ClientMessage, type ServerMessage } from './protocol';

export type ConnectionState = 'idle' | 'connecting' | 'open' | 'reconnecting' | 'closed';

/** The subset of the WebSocket API we use, so tests can inject a fake. */
export interface SocketLike {
  readyState: number;
  onopen: ((ev: unknown) => void) | null;
  onclose: ((ev: { code?: number; reason?: string }) => void) | null;
  onerror: ((ev: unknown) => void) | null;
  onmessage: ((ev: { data: unknown }) => void) | null;
  send(data: string): void;
  close(code?: number, reason?: string): void;
}
export type SocketFactory = (url: string) => SocketLike;

export interface VoxClientOptions {
  url: string;
  token?: string;
  systemPrompt?: string;
  createSocket?: SocketFactory;
  /** Reconnect backoff, in ms. */
  minBackoffMs?: number;
  maxBackoffMs?: number;
  pingIntervalMs?: number;
  setTimer?: (fn: () => void, ms: number) => unknown;
  clearTimer?: (handle: unknown) => void;
}

const OPEN = 1;

/**
 * Typed WebSocket client with automatic reconnect (exponential backoff),
 * keep-alive pings, and a small outbound queue for frames sent while reconnecting.
 */
export class VoxClient {
  private socket?: SocketLike;
  private state: ConnectionState = 'idle';
  private attempts = 0;
  private reconnectTimer?: unknown;
  private pingTimer?: unknown;
  private manualClose = false;
  private outbox: ClientMessage[] = [];
  private messageListeners = new Set<(msg: ServerMessage) => void>();
  private stateListeners = new Set<(state: ConnectionState) => void>();

  private readonly createSocket: SocketFactory;
  private readonly setTimer: (fn: () => void, ms: number) => unknown;
  private readonly clearTimer: (handle: unknown) => void;

  constructor(private readonly opts: VoxClientOptions) {
    this.createSocket = opts.createSocket ?? ((url) => new WebSocket(url) as unknown as SocketLike);
    this.setTimer = opts.setTimer ?? ((fn, ms) => setTimeout(fn, ms));
    this.clearTimer = opts.clearTimer ?? ((h) => clearTimeout(h as ReturnType<typeof setTimeout>));
  }

  get connectionState(): ConnectionState {
    return this.state;
  }

  connect(): void {
    this.manualClose = false;
    if (this.socket && (this.state === 'open' || this.state === 'connecting')) return;
    this.open();
  }

  disconnect(): void {
    this.manualClose = true;
    this.clearTimers();
    this.socket?.close(1000, 'client closed');
    this.socket = undefined;
    this.outbox = [];
    this.setState('closed');
  }

  send(msg: ClientMessage): void {
    if (this.socket?.readyState === OPEN && this.state === 'open') {
      this.socket.send(JSON.stringify(msg));
    } else if (msg.type !== 'ping' && msg.type !== 'response.cancel') {
      // Cancels and pings are meaningless after a reconnect, everything else is replayed.
      this.outbox.push(msg);
    }
  }

  onMessage(fn: (msg: ServerMessage) => void): () => void {
    this.messageListeners.add(fn);
    return () => this.messageListeners.delete(fn);
  }

  onStateChange(fn: (state: ConnectionState) => void): () => void {
    this.stateListeners.add(fn);
    return () => this.stateListeners.delete(fn);
  }

  /** Exposed for tests. */
  backoffFor(attempt: number): number {
    const min = this.opts.minBackoffMs ?? 500;
    const max = this.opts.maxBackoffMs ?? 10_000;
    return Math.min(max, min * 2 ** attempt);
  }

  private buildUrl(): string {
    if (!this.opts.token) return this.opts.url;
    const sep = this.opts.url.includes('?') ? '&' : '?';
    return `${this.opts.url}${sep}token=${encodeURIComponent(this.opts.token)}`;
  }

  private open(): void {
    this.setState(this.attempts === 0 ? 'connecting' : 'reconnecting');
    const socket = this.createSocket(this.buildUrl());
    this.socket = socket;

    socket.onopen = () => {
      if (socket !== this.socket) return;
      this.attempts = 0;
      this.setState('open');
      socket.send(JSON.stringify({ type: 'session.start', systemPrompt: this.opts.systemPrompt }));
      const pending = this.outbox;
      this.outbox = [];
      for (const msg of pending) socket.send(JSON.stringify(msg));
      this.schedulePing();
    };

    socket.onmessage = (ev) => {
      if (socket !== this.socket) return;
      const msg = parseServerMessage(ev.data);
      if (msg) for (const fn of this.messageListeners) fn(msg);
    };

    socket.onerror = () => {
      // onclose always follows and handles reconnection.
    };

    socket.onclose = (ev) => {
      if (socket !== this.socket) return;
      this.clearTimers();
      this.socket = undefined;
      // 4401 = unauthorized: retrying with the same token cannot succeed.
      if (this.manualClose || ev?.code === 4401) {
        this.setState('closed');
        return;
      }
      const delay = this.backoffFor(this.attempts++);
      this.setState('reconnecting');
      this.reconnectTimer = this.setTimer(() => this.open(), delay);
    };
  }

  private schedulePing(): void {
    const interval = this.opts.pingIntervalMs ?? 20_000;
    this.pingTimer = this.setTimer(() => {
      this.send({ type: 'ping', t: Date.now() });
      this.schedulePing();
    }, interval);
  }

  private clearTimers(): void {
    if (this.reconnectTimer !== undefined) this.clearTimer(this.reconnectTimer);
    if (this.pingTimer !== undefined) this.clearTimer(this.pingTimer);
    this.reconnectTimer = undefined;
    this.pingTimer = undefined;
  }

  private setState(state: ConnectionState): void {
    if (state === this.state) return;
    this.state = state;
    for (const fn of this.stateListeners) fn(state);
  }
}
