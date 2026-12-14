export interface AudioChunk {
  turnId: string;
  seq: number;
  text: string;
  audio: string;
  mimeType: string;
}

/** Platform audio output. The Expo implementation lives in src/audio/ExpoAudioOutput.ts. */
export interface AudioOutput {
  /** Plays one chunk and resolves when it has finished (or was stopped). */
  play(chunk: AudioChunk): Promise<void>;
  /** Stops whatever is playing right now. */
  stop(): Promise<void>;
}

export type QueueEvent =
  | { type: 'chunk.started'; chunk: AudioChunk }
  | { type: 'chunk.finished'; chunk: AudioChunk }
  | { type: 'drained'; turnId: string }
  | { type: 'error'; error: unknown; chunk: AudioChunk };

/**
 * Plays streamed audio chunks strictly in `seq` order, one after another.
 * Chunks may arrive out of order; a gap is waited for. Chunks from an older
 * turn are dropped as soon as a newer turn starts (barge-in).
 */
export class PlaybackQueue {
  private turnId?: string;
  private pending = new Map<number, AudioChunk>();
  private nextSeq = 0;
  private playing = false;
  private ended = false;
  private generation = 0;
  private listeners = new Set<(e: QueueEvent) => void>();

  constructor(private readonly output: AudioOutput) {}

  get isPlaying(): boolean {
    return this.playing;
  }

  get currentTurnId(): string | undefined {
    return this.turnId;
  }

  on(fn: (e: QueueEvent) => void): () => void {
    this.listeners.add(fn);
    return () => this.listeners.delete(fn);
  }

  enqueue(chunk: AudioChunk): void {
    if (chunk.turnId !== this.turnId) {
      if (this.turnId !== undefined && this.isStale(chunk.turnId)) return;
      this.resetFor(chunk.turnId);
    }
    if (chunk.seq < this.nextSeq) return; // duplicate
    this.pending.set(chunk.seq, chunk);
    void this.pump();
  }

  /** Marks that no more chunks will arrive for this turn, so `drained` can fire. */
  endTurn(turnId: string): void {
    if (turnId !== this.turnId) return;
    this.ended = true;
    this.maybeDrained();
  }

  /** Stops playback immediately and forgets all queued audio. */
  async clear(): Promise<void> {
    this.generation++;
    if (this.turnId) this.retired.add(this.turnId);
    this.pending.clear();
    this.turnId = undefined;
    this.ended = false;
    this.nextSeq = 0;
    const wasPlaying = this.playing;
    this.playing = false;
    if (wasPlaying) await this.output.stop();
  }

  private retired = new Set<string>();

  private isStale(turnId: string): boolean {
    return this.retired.has(turnId);
  }

  private resetFor(turnId: string): void {
    if (this.turnId) this.retired.add(this.turnId);
    if (this.playing) void this.output.stop();
    this.generation++;
    this.turnId = turnId;
    this.pending.clear();
    this.nextSeq = 0;
    this.ended = false;
    this.playing = false;
  }

  private async pump(): Promise<void> {
    if (this.playing) return;
    const gen = this.generation;
    let chunk = this.pending.get(this.nextSeq);
    while (chunk && gen === this.generation) {
      this.pending.delete(this.nextSeq);
      this.nextSeq++;
      this.playing = true;
      this.emit({ type: 'chunk.started', chunk });
      try {
        await this.output.play(chunk);
      } catch (error) {
        this.emit({ type: 'error', error, chunk });
      }
      if (gen !== this.generation) return;
      this.emit({ type: 'chunk.finished', chunk });
      this.playing = false;
      chunk = this.pending.get(this.nextSeq);
    }
    if (gen === this.generation) {
      this.playing = false;
      this.maybeDrained();
    }
  }

  private maybeDrained(): void {
    if (this.ended && !this.playing && this.pending.size === 0 && this.turnId) {
      const turnId = this.turnId;
      this.ended = false;
      this.emit({ type: 'drained', turnId });
    }
  }

  private emit(e: QueueEvent): void {
    for (const fn of this.listeners) fn(e);
  }
}
