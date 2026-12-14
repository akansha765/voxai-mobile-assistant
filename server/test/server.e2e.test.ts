import type { FastifyInstance } from 'fastify';
import type { AddressInfo } from 'node:net';
import { afterEach, describe, expect, it } from 'vitest';
import WebSocket from 'ws';
import { loadConfig } from '../src/config.js';
import type { ServerMessage } from '../src/protocol.js';
import { MockLlm, MockStt, MockTts } from '../src/providers/mock.js';
import { buildServer } from '../src/server.js';

let app: FastifyInstance | undefined;

async function start(env: Record<string, string> = {}) {
  const config = loadConfig({ LOG_LEVEL: 'silent', ...env });
  app = await buildServer({
    config,
    providers: { stt: new MockStt(), llm: new MockLlm(2), tts: new MockTts(5) },
    logger: false,
  });
  await app.listen({ port: 0, host: '127.0.0.1' });
  const { port } = app.server.address() as AddressInfo;
  return `127.0.0.1:${port}`;
}

afterEach(async () => {
  await app?.close();
  app = undefined;
});

/** Opens a socket and collects every server frame. */
async function connect(url: string) {
  const ws = new WebSocket(url);
  const frames: ServerMessage[] = [];
  const waiters: Array<{ pred: (m: ServerMessage) => boolean; resolve: (m: ServerMessage) => void }> = [];
  ws.on('message', (raw) => {
    const msg = JSON.parse(raw.toString()) as ServerMessage;
    frames.push(msg);
    for (const w of [...waiters]) {
      if (w.pred(msg)) {
        waiters.splice(waiters.indexOf(w), 1);
        w.resolve(msg);
      }
    }
  });
  await new Promise<void>((resolve, reject) => {
    ws.once('open', () => resolve());
    ws.once('error', reject);
  });
  const waitFor = <T extends ServerMessage['type']>(type: T, timeoutMs = 3000) =>
    new Promise<Extract<ServerMessage, { type: T }>>((resolve, reject) => {
      const found = frames.find((f) => f.type === type);
      if (found) return resolve(found as Extract<ServerMessage, { type: T }>);
      const timer = setTimeout(() => reject(new Error(`timed out waiting for ${type}`)), timeoutMs);
      waiters.push({
        pred: (m) => m.type === type,
        resolve: (m) => {
          clearTimeout(timer);
          resolve(m as Extract<ServerMessage, { type: T }>);
        },
      });
    });
  const send = (obj: unknown) => ws.send(JSON.stringify(obj));
  return { ws, frames, waitFor, send };
}

describe('WebSocket /v1/stream', () => {
  it('serves a health check', async () => {
    const host = await start();
    const res = await fetch(`http://${host}/health`);
    expect(res.status).toBe(200);
    expect(await res.json()).toMatchObject({ status: 'ok', providers: { llm: 'mock-llm' } });
  });

  it('runs a full voice turn: audio -> transcript -> streamed text + audio -> completed', async () => {
    const host = await start();
    const c = await connect(`ws://${host}/v1/stream`);
    const ready = await c.waitFor('session.ready');
    expect(ready.sessionId).toMatch(/[0-9a-f-]{36}/);

    c.send({ type: 'audio.commit', audio: Buffer.from('say: What time is it?').toString('base64'), mimeType: 'audio/m4a' });

    const transcript = await c.waitFor('transcript.final');
    expect(transcript.text).toBe('What time is it?');

    const done = await c.waitFor('response.completed');
    expect(done.text).toContain('You said: What time is it');
    expect(done.latency.totalMs).toBeGreaterThan(0);

    const deltas = c.frames.filter((f) => f.type === 'response.text.delta');
    const audio = c.frames.filter((f) => f.type === 'response.audio.chunk');
    expect(deltas.length).toBeGreaterThan(5);
    expect(audio.length).toBeGreaterThanOrEqual(2);
    expect(audio.map((a) => a.seq)).toEqual(audio.map((_, i) => i));
    // Every audio chunk arrives before completion.
    expect(c.frames.findIndex((f) => f.type === 'response.completed')).toBeGreaterThan(
      c.frames.findLastIndex((f) => f.type === 'response.audio.chunk'),
    );
    c.ws.close();
  });

  it('remembers earlier turns in the conversation', async () => {
    const host = await start();
    const c = await connect(`ws://${host}/v1/stream`);
    await c.waitFor('session.ready');
    c.send({ type: 'text.input', text: 'first question' });
    await c.waitFor('response.completed');
    c.frames.length = 0;
    c.send({ type: 'text.input', text: 'second question' });
    const done = await c.waitFor('response.completed');
    expect(done.text).toContain('second question');
    c.ws.close();
  });

  it('cancels an in-flight response on response.cancel', async () => {
    const host = await start();
    const c = await connect(`ws://${host}/v1/stream`);
    await c.waitFor('session.ready');
    c.send({ type: 'text.input', text: 'tell me a long story' });
    await c.waitFor('response.text.delta');
    c.send({ type: 'response.cancel' });
    const cancelled = await c.waitFor('response.cancelled');
    expect(cancelled.turnId).toBeDefined();
    await new Promise((r) => setTimeout(r, 100));
    expect(c.frames.some((f) => f.type === 'response.completed')).toBe(false);
    c.ws.close();
  });

  it('lets a new utterance interrupt the current one (barge-in)', async () => {
    const host = await start();
    const c = await connect(`ws://${host}/v1/stream`);
    await c.waitFor('session.ready');
    c.send({ type: 'text.input', text: 'first' });
    await c.waitFor('response.text.delta');
    c.send({ type: 'text.input', text: 'actually, second' });
    await c.waitFor('response.cancelled');
    const done = await c.waitFor('response.completed');
    expect(done.text).toContain('actually, second');
    expect(c.frames.filter((f) => f.type === 'response.completed')).toHaveLength(1);
    c.ws.close();
  });

  it('rejects malformed frames with a bad_request error', async () => {
    const host = await start();
    const c = await connect(`ws://${host}/v1/stream`);
    await c.waitFor('session.ready');
    c.ws.send('not json');
    const err = await c.waitFor('error');
    expect(err.code).toBe('bad_request');
    c.ws.close();
  });

  it('enforces the audio size limit', async () => {
    const host = await start({ MAX_AUDIO_BYTES: '100' });
    const c = await connect(`ws://${host}/v1/stream`);
    await c.waitFor('session.ready');
    c.send({ type: 'audio.commit', audio: Buffer.alloc(500).toString('base64') });
    const err = await c.waitFor('error');
    expect(err.code).toBe('audio_too_large');
    c.ws.close();
  });

  it('requires the auth token when configured', async () => {
    const host = await start({ AUTH_TOKEN: 'secret-token' });

    const denied = await connect(`ws://${host}/v1/stream`);
    const err = await denied.waitFor('error');
    expect(err.code).toBe('unauthorized');

    const allowed = await connect(`ws://${host}/v1/stream?token=secret-token`);
    await allowed.waitFor('session.ready');
    allowed.ws.close();
  });

  it('answers ping with pong', async () => {
    const host = await start();
    const c = await connect(`ws://${host}/v1/stream`);
    await c.waitFor('session.ready');
    c.send({ type: 'ping', t: 42 });
    expect(await c.waitFor('pong')).toEqual({ type: 'pong', t: 42 });
    c.ws.close();
  });
});
