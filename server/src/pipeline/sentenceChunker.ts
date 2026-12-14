/**
 * Splits a stream of LLM text deltas into speakable chunks.
 *
 * Text-to-speech sounds best on whole sentences, but waiting for the full reply
 * adds seconds of silence. The chunker emits a sentence as soon as it ends, and
 * the first chunk early (at a clause break) so the user hears audio quickly.
 */
export interface ChunkerOptions {
  /** A chunk is only emitted once it has at least this many characters. */
  minChars?: number;
  /** Force a break at a comma/semicolon/space once a chunk grows past this. */
  maxChars?: number;
  /** The first chunk may break at a clause boundary once it reaches this length. */
  firstChunkMinChars?: number;
}

const ABBREVIATIONS = new Set([
  'mr', 'mrs', 'ms', 'dr', 'prof', 'sr', 'jr', 'st', 'vs', 'etc', 'e.g', 'i.e', 'inc', 'ltd', 'no',
]);

export class SentenceChunker {
  private buffer = '';
  private emitted = 0;
  private readonly minChars: number;
  private readonly maxChars: number;
  private readonly firstChunkMinChars: number;

  constructor(opts: ChunkerOptions = {}) {
    this.minChars = opts.minChars ?? 12;
    this.maxChars = opts.maxChars ?? 220;
    this.firstChunkMinChars = opts.firstChunkMinChars ?? 40;
  }

  /** Adds a delta and returns any chunks that are now complete. */
  push(delta: string): string[] {
    this.buffer += delta;
    const out: string[] = [];
    for (;;) {
      const cut = this.findCut();
      if (cut === -1) break;
      const chunk = this.buffer.slice(0, cut).trim();
      this.buffer = this.buffer.slice(cut);
      if (chunk) {
        out.push(chunk);
        this.emitted++;
      }
    }
    return out;
  }

  /** Returns whatever is left once the stream has ended. */
  flush(): string[] {
    const rest = this.buffer.trim();
    this.buffer = '';
    if (!rest) return [];
    this.emitted++;
    return [rest];
  }

  private findCut(): number {
    const buf = this.buffer;
    // Sentence end: . ! ? (optionally followed by quotes/brackets) and then whitespace.
    const sentenceEnd = /[.!?…]+["')\]]*\s+/g;
    let match: RegExpExecArray | null;
    while ((match = sentenceEnd.exec(buf)) !== null) {
      const end = match.index + match[0].length;
      const candidate = buf.slice(0, match.index + 1).trim();
      if (candidate.length < this.minChars) continue;
      if (this.isAbbreviationOrNumber(buf, match.index)) continue;
      return end;
    }

    // Newlines are natural breaks too (LLMs sometimes use them despite instructions).
    const nl = buf.indexOf('\n');
    if (nl !== -1 && buf.slice(0, nl).trim().length >= this.minChars) return nl + 1;

    // Get the very first audio out fast: break the first chunk at a clause.
    const isFirst = this.emitted === 0;
    const clauseLimit = isFirst ? this.firstChunkMinChars : this.maxChars;
    if (buf.length >= clauseLimit) {
      // The first chunk may break at any clause seen so far; later ones only within maxChars.
      const searchUpTo = Math.min(buf.length, this.maxChars);
      const clause = this.lastIndexOfAny(buf, [', ', '; ', ': ', ' — ', ' - '], searchUpTo);
      if (clause !== -1 && clause >= this.minChars) return clause + 2;
      if (buf.length >= this.maxChars) {
        const space = buf.lastIndexOf(' ', this.maxChars);
        return space > this.minChars ? space + 1 : this.maxChars;
      }
    }
    return -1;
  }

  private isAbbreviationOrNumber(buf: string, dotIndex: number): boolean {
    if (buf[dotIndex] !== '.') return false;
    const before = buf.slice(0, dotIndex);
    const word = before.split(/\s+/).at(-1)?.toLowerCase().replace(/[^a-z.]/g, '') ?? '';
    if (ABBREVIATIONS.has(word)) return true;
    // "3.5" is not a sentence end, but "in 2024. Next" is.
    const next = buf[dotIndex + 1];
    return /\d/.test(before.at(-1) ?? '') && next !== undefined && /\d/.test(next);
  }

  private lastIndexOfAny(buf: string, needles: string[], limit: number): number {
    let best = -1;
    for (const n of needles) best = Math.max(best, buf.lastIndexOf(n, limit));
    return best;
  }
}
