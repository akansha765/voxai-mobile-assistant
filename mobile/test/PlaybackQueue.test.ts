import { describe, expect, it } from 'vitest';
import { PlaybackQueue, type AudioChunk, type AudioOutput } from '../src/lib/PlaybackQueue';

const tick = (ms = 0) => new Promise((r) => setTimeout(r, ms));

/** Fake speaker: records what is played; each chunk "plays" until finished manually or after a delay. */
function fakeOutput(autoMs?: number) {
  const played: string[] = [];
  let finish: (() => void) | undefined;
  const output: AudioOutput = {
    play(chunk) {
      played.push(`${chunk.turnId}:${chunk.seq}`);
      return new Promise<void>((resolve) => {
        finish = resolve;
        if (autoMs !== undefined) setTimeout(resolve, autoMs);
      });
    },
    async stop() {
      finish?.();
    },
  };
  return { output, played, finishCurrent: () => finish?.() };
}

const chunk = (turnId: string, seq: number): AudioChunk => ({
  turnId,
  seq,
  text: `sentence ${seq}`,
  audio: 'AAAA',
  mimeType: 'audio/mpeg',
});

describe('PlaybackQueue', () => {
  it('plays chunks in sequence order even when they arrive out of order', async () => {
    const { output, played } = fakeOutput(1);
    const q = new PlaybackQueue(output);
    q.enqueue(chunk('t1', 1));
    q.enqueue(chunk('t1', 0));
    q.enqueue(chunk('t1', 2));
    await tick(30);
    expect(played).toEqual(['t1:0', 't1:1', 't1:2']);
  });

  it('waits for a missing chunk instead of skipping it', async () => {
    const { output, played } = fakeOutput(1);
    const q = new PlaybackQueue(output);
    q.enqueue(chunk('t1', 0));
    q.enqueue(chunk('t1', 2));
    await tick(20);
    expect(played).toEqual(['t1:0']);
    q.enqueue(chunk('t1', 1));
    await tick(20);
    expect(played).toEqual(['t1:0', 't1:1', 't1:2']);
  });

  it('never plays two chunks at once', async () => {
    const { output, played, finishCurrent } = fakeOutput();
    const q = new PlaybackQueue(output);
    q.enqueue(chunk('t1', 0));
    q.enqueue(chunk('t1', 1));
    await tick();
    expect(played).toEqual(['t1:0']);
    finishCurrent();
    await tick();
    expect(played).toEqual(['t1:0', 't1:1']);
  });

  it('emits drained after the last chunk of an ended turn', async () => {
    const { output } = fakeOutput(1);
    const q = new PlaybackQueue(output);
    const events: string[] = [];
    q.on((e) => events.push(e.type));
    q.enqueue(chunk('t1', 0));
    q.endTurn('t1');
    await tick(20);
    expect(events).toEqual(['chunk.started', 'chunk.finished', 'drained']);
  });

  it('drops the old turn when a new turn starts (barge-in)', async () => {
    const { output, played } = fakeOutput(5);
    const q = new PlaybackQueue(output);
    q.enqueue(chunk('old', 0));
    q.enqueue(chunk('old', 1));
    await tick(1);
    q.enqueue(chunk('new', 0));
    q.enqueue(chunk('old', 2)); // late chunk from the interrupted turn
    await tick(40);
    expect(played).toEqual(['old:0', 'new:0']);
  });

  it('clear() stops playback and ignores later chunks of the cleared turn', async () => {
    const { output, played } = fakeOutput();
    const q = new PlaybackQueue(output);
    q.enqueue(chunk('t1', 0));
    q.enqueue(chunk('t1', 1));
    await tick();
    await q.clear();
    q.enqueue(chunk('t1', 2));
    await tick(10);
    expect(played).toEqual(['t1:0']);
    expect(q.isPlaying).toBe(false);
  });

  it('keeps going when one chunk fails to play', async () => {
    const played: number[] = [];
    const q = new PlaybackQueue({
      async play(c) {
        played.push(c.seq);
        if (c.seq === 0) throw new Error('decode error');
      },
      async stop() {},
    });
    const errors: unknown[] = [];
    q.on((e) => e.type === 'error' && errors.push(e.error));
    q.enqueue(chunk('t1', 0));
    q.enqueue(chunk('t1', 1));
    await tick(10);
    expect(played).toEqual([0, 1]);
    expect(errors).toHaveLength(1);
  });
});
