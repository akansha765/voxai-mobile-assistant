import { describe, expect, it } from 'vitest';
import { SentenceChunker } from '../src/pipeline/sentenceChunker.js';

function run(deltas: string[], opts?: ConstructorParameters<typeof SentenceChunker>[0]): string[] {
  const c = new SentenceChunker(opts);
  const out: string[] = [];
  for (const d of deltas) out.push(...c.push(d));
  out.push(...c.flush());
  return out;
}

const tokens = (s: string) => s.match(/\S+\s*/g) ?? [];

describe('SentenceChunker', () => {
  it('splits a streamed reply into sentences', () => {
    const out = run(tokens('The weather is sunny today. Expect a high of 31 degrees! Do you need anything else? '));
    expect(out).toEqual([
      'The weather is sunny today.',
      'Expect a high of 31 degrees!',
      'Do you need anything else?',
    ]);
  });

  it('does not split on decimals or common abbreviations', () => {
    const out = run(tokens('Version 3.5 was released by Dr. Rao in 2024. It is faster. '));
    expect(out).toEqual(['Version 3.5 was released by Dr. Rao in 2024.', 'It is faster.']);
  });

  it('merges very short sentences into the next one', () => {
    const out = run(tokens('Hi. Okay. I can definitely help with that request. '));
    expect(out).toEqual(['Hi. Okay. I can definitely help with that request.']);
  });

  it('emits the first chunk early at a clause break to cut time-to-first-audio', () => {
    const out = run(
      tokens(
        'Sure, here is a long answer that keeps going without any full stop for quite a while, and it continues',
      ),
    );
    expect(out[0]).toBe('Sure, here is a long answer that keeps going without any full stop for quite a while,');
    expect(out.join(' ')).toContain('and it continues');
  });

  it('force-breaks runaway text at maxChars', () => {
    const long = 'word '.repeat(100);
    const out = run([long], { maxChars: 50, firstChunkMinChars: 50 });
    expect(out.length).toBeGreaterThan(5);
    for (const chunk of out) expect(chunk.length).toBeLessThanOrEqual(50);
  });

  it('flushes the trailing fragment without punctuation', () => {
    expect(run(['Ending without punctuation'])).toEqual(['Ending without punctuation']);
  });

  it('handles character-by-character deltas', () => {
    const text = 'First sentence is here. Second sentence follows. ';
    expect(run([...text])).toEqual(['First sentence is here.', 'Second sentence follows.']);
  });

  it('treats newlines as breaks', () => {
    expect(run(['Line number one\nLine number two'])).toEqual(['Line number one', 'Line number two']);
  });
});
