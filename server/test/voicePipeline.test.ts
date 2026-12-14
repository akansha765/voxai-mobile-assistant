import { describe, expect, it } from 'vitest';
import { runTurn } from '../src/pipeline/voicePipeline.js';
import type { ServerMessage } from '../src/protocol.js';
import type { LlmProvider, TtsProvider } from '../src/providers/types.js';

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

function llmFrom(tokens: string[], delayMs = 1): LlmProvider {
  return {
    name: 'test-llm',
    async *stream({ signal }) {
      for (const t of tokens) {
        await sleep(delayMs);
        if (signal?.aborted) return;
        yield t;
      }
    },
  };
}

/** TTS whose latency depends on the sentence, so later sentences can finish first. */
function ttsWithDelays(delays: Record<string, number>, log: string[] = []): TtsProvider {
  return {
    name: 'test-tts',
    async synthesize(text) {
      log.push(`start:${text}`);
      await sleep(delays[text] ?? 1);
      return { data: Buffer.from(text), mimeType: 'audio/mpeg' };
    },
  };
}

function base(overrides: Partial<Parameters<typeof runTurn>[0]> = {}) {
  const events: ServerMessage[] = [];
  return {
    events,
    opts: {
      turnId: 't1',
      system: 'sys',
      history: [{ role: 'user' as const, content: 'hi' }],
      llm: llmFrom(['Hello there friend. ', 'This is sentence two. ', 'And the third one.']),
      tts: ttsWithDelays({}),
      emit: (m: ServerMessage) => events.push(m),
      signal: new AbortController().signal,
      ttsConcurrency: 3,
      ...overrides,
    },
  };
}

describe('runTurn', () => {
  it('streams text deltas and emits one audio chunk per sentence', async () => {
    const { events, opts } = base();
    const result = await runTurn(opts);

    expect(result.text).toBe('Hello there friend. This is sentence two. And the third one.');
    expect(events[0]).toEqual({ type: 'response.started', turnId: 't1' });
    expect(events.filter((e) => e.type === 'response.text.delta')).toHaveLength(3);

    const audio = events.filter((e) => e.type === 'response.audio.chunk');
    expect(audio.map((a) => a.text)).toEqual(['Hello there friend.', 'This is sentence two.', 'And the third one.']);
    expect(audio.map((a) => a.seq)).toEqual([0, 1, 2]);
    expect(Buffer.from(audio[0]!.audio, 'base64').toString()).toBe('Hello there friend.');
  });

  it('keeps audio in order even when a later sentence is synthesised first', async () => {
    const { events, opts } = base({
      tts: ttsWithDelays({ 'Hello there friend.': 60, 'This is sentence two.': 5, 'And the third one.': 5 }),
    });
    await runTurn(opts);
    const audio = events.filter((e) => e.type === 'response.audio.chunk');
    expect(audio.map((a) => a.seq)).toEqual([0, 1, 2]);
  });

  it('starts synthesising before the LLM has finished (pipelining)', async () => {
    const order: string[] = [];
    const llm: LlmProvider = {
      name: 'slow',
      async *stream() {
        yield 'The first sentence is ready. ';
        await sleep(40);
        order.push('llm:second');
        yield 'Second sentence arrives later.';
      },
    };
    const { opts } = base({ llm, tts: ttsWithDelays({}, order) });
    await runTurn(opts);
    expect(order.indexOf('start:The first sentence is ready.')).toBeLessThan(order.indexOf('llm:second'));
  });

  it('respects the TTS concurrency limit', async () => {
    let active = 0;
    let peak = 0;
    const tts: TtsProvider = {
      name: 'counting',
      async synthesize(text) {
        active++;
        peak = Math.max(peak, active);
        await sleep(15);
        active--;
        return { data: Buffer.from(text), mimeType: 'audio/mpeg' };
      },
    };
    const sentences = Array.from({ length: 8 }, (_, i) => `This is sentence number ${i}. `);
    const { opts } = base({ llm: llmFrom(sentences, 0), tts, ttsConcurrency: 2 });
    await runTurn(opts);
    expect(peak).toBeLessThanOrEqual(2);
  });

  it('stops emitting once aborted (barge-in)', async () => {
    const controller = new AbortController();
    const { events, opts } = base({
      llm: llmFrom(Array.from({ length: 50 }, (_, i) => `Sentence number ${i} here. `), 2),
      signal: controller.signal,
    });
    setTimeout(() => controller.abort(), 15);
    await expect(runTurn(opts)).rejects.toThrow(/abort/i);
    const countAtAbort = events.length;
    await sleep(30);
    expect(events.length).toBe(countAtAbort);
    expect(events.some((e) => e.type === 'response.completed')).toBe(false);
  });

  it('reports llm_failed when the model errors', async () => {
    const llm: LlmProvider = {
      name: 'broken',
      // eslint-disable-next-line require-yield
      async *stream() {
        throw new Error('rate limited');
      },
    };
    const { opts } = base({ llm });
    await expect(runTurn(opts)).rejects.toMatchObject({ code: 'llm_failed', message: 'rate limited' });
  });

  it('reports tts_failed when synthesis errors', async () => {
    const tts: TtsProvider = {
      name: 'broken',
      async synthesize() {
        throw new Error('voice unavailable');
      },
    };
    const { opts } = base({ tts });
    await expect(runTurn(opts)).rejects.toMatchObject({ code: 'tts_failed' });
  });

  it('computes latency metrics from an injected clock', async () => {
    let t = 1000;
    const { opts } = base({ now: () => (t += 10), startedAt: 1000, sttMs: 120 });
    const { latency } = await runTurn(opts);
    expect(latency.sttMs).toBe(120);
    expect(latency.firstTokenMs).toBeGreaterThan(0);
    expect(latency.firstAudioMs).toBeGreaterThanOrEqual(latency.firstTokenMs);
    expect(latency.totalMs).toBeGreaterThanOrEqual(latency.firstAudioMs);
  });
});
