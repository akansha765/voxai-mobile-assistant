import { describe, expect, it } from 'vitest';
import { VoxClient, type SocketLike } from '../src/lib/VoxClient';

class FakeSocket implements SocketLike {
  readyState = 0;
  sent: unknown[] = [];
  onopen: SocketLike['onopen'] = null;
  onclose: SocketLike['onclose'] = null;
  onerror: SocketLike['onerror'] = null;
  onmessage: SocketLike['onmessage'] = null;
  constructor(readonly url: string) {}
  send(data: string) {
    this.sent.push(JSON.parse(data));
  }
  close(code = 1000) {
    this.readyState = 3;
    this.onclose?.({ code });
  }
  // test helpers
  open() {
    this.readyState = 1;
    this.onopen?.({});
  }
  receive(obj: unknown) {
    this.onmessage?.({ data: JSON.stringify(obj) });
  }
  drop(code = 1006) {
    this.readyState = 3;
    this.onclose?.({ code });
  }
}

function setup(extra: Partial<ConstructorParameters<typeof VoxClient>[0]> = {}) {
  const sockets: FakeSocket[] = [];
  const timers: Array<{ fn: () => void; ms: number; cleared: boolean }> = [];
  const client = new VoxClient({
    url: 'ws://host/v1/stream',
    createSocket: (url) => {
      const s = new FakeSocket(url);
      sockets.push(s);
      return s;
    },
    setTimer: (fn, ms) => {
      const t = { fn, ms, cleared: false };
      timers.push(t);
      return t;
    },
    clearTimer: (h) => {
      (h as { cleared: boolean }).cleared = true;
    },
    ...extra,
  });
  const runTimers = (filter?: (ms: number) => boolean) => {
    for (const t of timers.splice(0)) if (!t.cleared && (!filter || filter(t.ms))) t.fn();
  };
  return { client, sockets, timers, runTimers };
}

describe('VoxClient', () => {
  it('sends session.start on open and delivers parsed server messages', () => {
    const { client, sockets } = setup({ systemPrompt: 'be brief' });
    const received: unknown[] = [];
    client.onMessage((m) => received.push(m));
    client.connect();
    sockets[0]!.open();
    expect(sockets[0]!.sent[0]).toEqual({ type: 'session.start', systemPrompt: 'be brief' });
    sockets[0]!.receive({ type: 'pong', t: 1 });
    sockets[0]!.onmessage?.({ data: 'garbage' });
    expect(received).toEqual([{ type: 'pong', t: 1 }]);
  });

  it('appends the auth token to the URL', () => {
    const { client, sockets } = setup({ token: 'a b' });
    client.connect();
    expect(sockets[0]!.url).toBe('ws://host/v1/stream?token=a%20b');
  });

  it('queues messages while offline and flushes them after connecting', () => {
    const { client, sockets } = setup();
    client.connect();
    client.send({ type: 'text.input', text: 'hello' });
    client.send({ type: 'response.cancel' }); // not worth replaying
    sockets[0]!.open();
    expect(sockets[0]!.sent).toEqual([{ type: 'session.start' }, { type: 'text.input', text: 'hello' }]);
  });

  it('reconnects with exponential backoff after a dropped connection', () => {
    const { client, sockets, timers, runTimers } = setup({ minBackoffMs: 100, maxBackoffMs: 1000 });
    const states: string[] = [];
    client.onStateChange((s) => states.push(s));
    client.connect();
    sockets[0]!.open();
    runTimers((ms) => ms !== 100 && ms !== 200); // drop ping timer
    sockets[0]!.drop();
    expect(timers.at(-1)!.ms).toBe(100);
    runTimers();
    expect(sockets).toHaveLength(2);
    sockets[1]!.drop();
    expect(timers.at(-1)!.ms).toBe(200);
    expect(states).toEqual(['connecting', 'open', 'reconnecting']);
    expect(client.backoffFor(10)).toBe(1000);
  });

  it('does not reconnect after an unauthorized close or a manual disconnect', () => {
    const a = setup();
    a.client.connect();
    a.sockets[0]!.drop(4401);
    expect(a.client.connectionState).toBe('closed');
    expect(a.timers).toHaveLength(0);

    const b = setup();
    b.client.connect();
    b.sockets[0]!.open();
    b.client.disconnect();
    expect(b.client.connectionState).toBe('closed');
    expect(b.sockets).toHaveLength(1);
  });

  it('sends keep-alive pings while open', () => {
    const { client, sockets, timers } = setup({ pingIntervalMs: 5000 });
    client.connect();
    sockets[0]!.open();
    const ping = timers.find((t) => t.ms === 5000)!;
    ping.fn();
    expect(sockets[0]!.sent.at(-1)).toMatchObject({ type: 'ping' });
  });
});
