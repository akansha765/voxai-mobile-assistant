import { describe, expect, it } from 'vitest';
import { assistantReducer, initialAssistantState, type AssistantAction, type AssistantState } from '../src/lib/assistantReducer';
import { formatMs, meteringToLevel } from '../src/lib/audioLevel';

const run = (actions: AssistantAction[], from: AssistantState = initialAssistantState) =>
  actions.reduce(assistantReducer, from);

const latency = { sttMs: 300, firstTokenMs: 420, firstAudioMs: 650, totalMs: 1800 };

describe('assistantReducer', () => {
  it('walks through a spoken turn: listening -> transcribing -> thinking -> speaking -> idle', () => {
    let s = run([{ type: 'listening.start' }]);
    expect(s.status).toBe('listening');
    s = run([{ type: 'listening.stop' }], s);
    expect(s.status).toBe('transcribing');
    s = run([{ type: 'server', msg: { type: 'transcript.final', turnId: 't1', text: 'Hi' } }], s);
    expect(s.status).toBe('thinking');
    expect(s.items).toEqual([{ id: 'u-t1', role: 'user', text: 'Hi' }]);

    s = run(
      [
        { type: 'server', msg: { type: 'response.started', turnId: 't1' } },
        { type: 'server', msg: { type: 'response.text.delta', turnId: 't1', delta: 'Hello ' } },
        { type: 'server', msg: { type: 'response.text.delta', turnId: 't1', delta: 'there.' } },
        { type: 'speaking', text: 'Hello there.' },
      ],
      s,
    );
    expect(s.status).toBe('speaking');
    expect(s.speakingText).toBe('Hello there.');
    expect(s.items[1]).toMatchObject({ role: 'assistant', text: 'Hello there.', streaming: true });

    s = run(
      [
        { type: 'server', msg: { type: 'response.completed', turnId: 't1', text: 'Hello there.', latency } },
        { type: 'playback.drained', turnId: 't1' },
      ],
      s,
    );
    expect(s.status).toBe('idle');
    expect(s.items[1]).toMatchObject({ streaming: false, latency });
  });

  it('does not duplicate a typed message when the server echoes the transcript', () => {
    const s = run([
      { type: 'text.sent', text: 'Weather?', localId: 'l1' },
      { type: 'server', msg: { type: 'transcript.final', turnId: 't1', text: 'Weather?' } },
    ]);
    expect(s.items).toHaveLength(1);
  });

  it('marks the active answer as interrupted on barge-in', () => {
    const s = run([
      { type: 'server', msg: { type: 'response.started', turnId: 't1' } },
      { type: 'server', msg: { type: 'response.text.delta', turnId: 't1', delta: 'Long story' } },
      { type: 'interrupt' },
    ]);
    expect(s.status).toBe('idle');
    expect(s.items[0]).toMatchObject({ interrupted: true, streaming: false });
  });

  it('ignores deltas from a turn that is no longer active', () => {
    const s = run([
      { type: 'server', msg: { type: 'response.started', turnId: 't2' } },
      { type: 'server', msg: { type: 'response.text.delta', turnId: 't1', delta: 'stale' } },
    ]);
    expect(s.items).toHaveLength(0);
  });

  it('ignores playback.drained for an old turn', () => {
    const s = run([
      { type: 'server', msg: { type: 'response.started', turnId: 't2' } },
      { type: 'speaking', text: 'x' },
      { type: 'playback.drained', turnId: 't1' },
    ]);
    expect(s.status).toBe('speaking');
  });

  it('shows friendly error messages', () => {
    const s = run([{ type: 'server', msg: { type: 'error', code: 'empty_transcript', message: 'raw' } }]);
    expect(s.error).toMatch(/didn't catch that/);
    expect(s.status).toBe('idle');
  });

  it('records the providers reported by the server', () => {
    const s = run([{ type: 'server', msg: { type: 'session.ready', sessionId: 's', llm: 'a', stt: 'b', tts: 'c' } }]);
    expect(s.providers).toEqual({ llm: 'a', stt: 'b', tts: 'c' });
  });
});

describe('audio helpers', () => {
  it('maps dBFS metering to a 0..1 level', () => {
    expect(meteringToLevel(-160)).toBe(0);
    expect(meteringToLevel(-30)).toBeCloseTo(0.5);
    expect(meteringToLevel(0)).toBe(1);
    expect(meteringToLevel(Number.NaN)).toBe(0);
  });

  it('formats latencies', () => {
    expect(formatMs(420.4)).toBe('420 ms');
    expect(formatMs(1830)).toBe('1.8 s');
  });
});
