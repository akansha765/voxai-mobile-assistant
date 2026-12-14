import type {
  AudioInput,
  LlmProvider,
  LlmStreamRequest,
  SttProvider,
  SynthesizedAudio,
  TtsProvider,
} from './types.js';

function sleep(ms: number, signal?: AbortSignal): Promise<void> {
  return new Promise((resolve, reject) => {
    if (signal?.aborted) return reject(signal.reason ?? new Error('aborted'));
    const timer = setTimeout(resolve, ms);
    signal?.addEventListener(
      'abort',
      () => {
        clearTimeout(timer);
        reject(signal.reason ?? new Error('aborted'));
      },
      { once: true },
    );
  });
}

/**
 * Mock providers let the whole pipeline run without API keys: in tests, in CI
 * and for a quick local demo of the mobile app.
 */
export class MockStt implements SttProvider {
  readonly name = 'mock-stt';
  constructor(private readonly fixedText = 'Hello VoxAI, what can you do?') {}

  async transcribe(audio: AudioInput, signal?: AbortSignal): Promise<string> {
    await sleep(20, signal);
    // A tiny convention for tests: utf-8 payloads starting with "say:" are echoed as the transcript.
    const asText = audio.data.toString('utf8');
    return asText.startsWith('say:') ? asText.slice(4).trim() : this.fixedText;
  }
}

export class MockLlm implements LlmProvider {
  readonly name = 'mock-llm';
  constructor(private readonly tokenDelayMs = 15) {}

  async *stream(req: LlmStreamRequest): AsyncIterable<string> {
    const last = req.messages.at(-1)?.content ?? '';
    const reply =
      `You said: ${last.replace(/[.?!]+$/, '')}. ` +
      'I am running in mock mode, so no API keys are needed. ' +
      'Add your OpenAI or Anthropic key to hear a real answer!';
    for (const token of reply.match(/\S+\s*/g) ?? []) {
      await sleep(this.tokenDelayMs, req.signal);
      yield token;
    }
  }
}

export class MockTts implements TtsProvider {
  readonly name = 'mock-tts';
  constructor(private readonly delayMs = 30) {}

  async synthesize(text: string, signal?: AbortSignal): Promise<SynthesizedAudio> {
    await sleep(this.delayMs, signal);
    // A soft tone whose length follows the sentence, so the app's playback queue
    // can be demoed end to end without a real voice.
    const words = text.split(/\s+/).filter(Boolean).length;
    return { data: toneWav(Math.min(0.12 * words, 2.5)), mimeType: 'audio/wav' };
  }
}

/** Builds a 16 kHz mono 16-bit PCM WAV containing a faded 440 Hz tone. */
export function toneWav(seconds: number, freq = 440, sampleRate = 16000): Buffer {
  const samples = Math.max(1, Math.round(seconds * sampleRate));
  const buf = Buffer.alloc(44 + samples * 2);
  buf.write('RIFF', 0);
  buf.writeUInt32LE(36 + samples * 2, 4);
  buf.write('WAVE', 8);
  buf.write('fmt ', 12);
  buf.writeUInt32LE(16, 16); // fmt chunk size
  buf.writeUInt16LE(1, 20); // PCM
  buf.writeUInt16LE(1, 22); // mono
  buf.writeUInt32LE(sampleRate, 24);
  buf.writeUInt32LE(sampleRate * 2, 28); // byte rate
  buf.writeUInt16LE(2, 32); // block align
  buf.writeUInt16LE(16, 34); // bits per sample
  buf.write('data', 36);
  buf.writeUInt32LE(samples * 2, 40);
  const fade = Math.min(800, samples / 2);
  for (let i = 0; i < samples; i++) {
    const env = Math.min(1, i / fade, (samples - i) / fade);
    const v = Math.sin((2 * Math.PI * freq * i) / sampleRate) * 0.2 * env;
    buf.writeInt16LE(Math.round(v * 32767), 44 + i * 2);
  }
  return buf;
}
