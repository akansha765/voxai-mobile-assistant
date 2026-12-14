import type { LatencyMetrics, ServerMessage } from '../protocol.js';
import type { ChatMessage, LlmProvider, SynthesizedAudio, TtsProvider } from '../providers/types.js';
import { SentenceChunker } from './sentenceChunker.js';

export interface TurnOptions {
  turnId: string;
  system: string;
  history: ChatMessage[];
  llm: LlmProvider;
  tts: TtsProvider;
  emit: (msg: ServerMessage) => void;
  signal: AbortSignal;
  ttsConcurrency: number;
  /** Time already spent on speech-to-text, reported in the latency metrics. */
  sttMs?: number;
  startedAt?: number;
  now?: () => number;
}

export class PipelineError extends Error {
  constructor(
    readonly code: 'llm_failed' | 'tts_failed',
    message: string,
    readonly cause?: unknown,
  ) {
    super(message);
  }
}

/** Minimal counting semaphore so only N TTS requests run at once. */
class Semaphore {
  private waiters: Array<() => void> = [];
  constructor(private available: number) {}

  async acquire(): Promise<() => void> {
    if (this.available > 0) {
      this.available--;
    } else {
      await new Promise<void>((resolve) => this.waiters.push(resolve));
    }
    return () => {
      const next = this.waiters.shift();
      if (next) next();
      else this.available++;
    };
  }
}

/**
 * Runs one assistant turn:
 *
 *   LLM token stream ──► sentence chunker ──► parallel TTS (bounded) ──► ordered audio chunks
 *          │
 *          └──────────► text deltas to the client straight away
 *
 * Audio for sentence N+1 is synthesised while sentence N plays, but chunks are
 * always emitted in order. Returns the full assistant text.
 */
export async function runTurn(opts: TurnOptions): Promise<{ text: string; latency: LatencyMetrics }> {
  const now = opts.now ?? Date.now;
  const startedAt = opts.startedAt ?? now();
  const { turnId, emit, signal } = opts;
  const chunker = new SentenceChunker();
  const semaphore = new Semaphore(opts.ttsConcurrency);

  let fullText = '';
  let firstTokenAt: number | undefined;
  let firstAudioAt: number | undefined;
  let seq = 0;
  let emitChain: Promise<void> = Promise.resolve();
  let ttsError: unknown;

  const scheduleTts = (sentence: string) => {
    const mySeq = seq++;
    const audioPromise: Promise<SynthesizedAudio> = (async () => {
      const release = await semaphore.acquire();
      try {
        return await opts.tts.synthesize(sentence, signal);
      } finally {
        release();
      }
    })();
    // Keep a handled rejection; the error surfaces through the emit chain.
    audioPromise.catch(() => undefined);

    emitChain = emitChain.then(async () => {
      if (ttsError || signal.aborted) return;
      try {
        const audio = await audioPromise;
        if (signal.aborted) return;
        firstAudioAt ??= now();
        emit({
          type: 'response.audio.chunk',
          turnId,
          seq: mySeq,
          text: sentence,
          audio: audio.data.toString('base64'),
          mimeType: audio.mimeType,
        });
      } catch (err) {
        if (!signal.aborted) ttsError = err;
      }
    });
  };

  emit({ type: 'response.started', turnId });

  try {
    for await (const delta of opts.llm.stream({ system: opts.system, messages: opts.history, signal })) {
      if (signal.aborted) break;
      firstTokenAt ??= now();
      fullText += delta;
      emit({ type: 'response.text.delta', turnId, delta });
      for (const sentence of chunker.push(delta)) scheduleTts(sentence);
      if (ttsError) break;
    }
  } catch (err) {
    if (signal.aborted) throw abortError(signal);
    throw new PipelineError('llm_failed', describe(err), err);
  }

  if (signal.aborted) throw abortError(signal);
  if (!ttsError) for (const sentence of chunker.flush()) scheduleTts(sentence);

  await emitChain;
  if (signal.aborted) throw abortError(signal);
  if (ttsError) throw new PipelineError('tts_failed', describe(ttsError), ttsError);

  const end = now();
  return {
    text: fullText.trim(),
    latency: {
      sttMs: opts.sttMs ?? 0,
      firstTokenMs: (firstTokenAt ?? end) - startedAt,
      firstAudioMs: (firstAudioAt ?? end) - startedAt,
      totalMs: end - startedAt,
    },
  };
}

export function isAbortError(err: unknown): boolean {
  return err instanceof Error && (err.name === 'AbortError' || err.message === 'aborted');
}

function abortError(signal: AbortSignal): Error {
  const reason: unknown = signal.reason;
  if (reason instanceof Error && reason.name === 'AbortError') return reason;
  const err = new Error('aborted');
  err.name = 'AbortError';
  return err;
}

function describe(err: unknown): string {
  return err instanceof Error ? err.message : String(err);
}
