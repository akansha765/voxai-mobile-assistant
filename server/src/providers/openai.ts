import OpenAI, { toFile } from 'openai';
import type {
  AudioInput,
  LlmProvider,
  LlmStreamRequest,
  SttProvider,
  SynthesizedAudio,
  TtsProvider,
} from './types.js';

const EXTENSION_BY_MIME: Record<string, string> = {
  'audio/m4a': 'm4a',
  'audio/x-m4a': 'm4a',
  'audio/mp4': 'm4a',
  'audio/aac': 'm4a',
  'audio/wav': 'wav',
  'audio/x-wav': 'wav',
  'audio/webm': 'webm',
  'audio/mpeg': 'mp3',
  'audio/mp3': 'mp3',
  'audio/ogg': 'ogg',
};

export function extensionForMime(mimeType: string): string {
  return EXTENSION_BY_MIME[mimeType.toLowerCase().split(';')[0]!.trim()] ?? 'm4a';
}

export class OpenAiStt implements SttProvider {
  readonly name = 'openai-stt';
  constructor(
    private readonly client: OpenAI,
    private readonly model: string,
  ) {}

  async transcribe(audio: AudioInput, signal?: AbortSignal): Promise<string> {
    const file = await toFile(audio.data, `utterance.${extensionForMime(audio.mimeType)}`, {
      type: audio.mimeType,
    });
    const result = await this.client.audio.transcriptions.create({ file, model: this.model }, { signal });
    return result.text.trim();
  }
}

export class OpenAiLlm implements LlmProvider {
  readonly name = 'openai-llm';
  constructor(
    private readonly client: OpenAI,
    private readonly model: string,
  ) {}

  async *stream(req: LlmStreamRequest): AsyncIterable<string> {
    const stream = await this.client.chat.completions.create(
      {
        model: this.model,
        stream: true,
        messages: [{ role: 'system', content: req.system }, ...req.messages],
      },
      { signal: req.signal },
    );
    for await (const chunk of stream) {
      const delta = chunk.choices[0]?.delta?.content;
      if (delta) yield delta;
    }
  }
}

export class OpenAiTts implements TtsProvider {
  readonly name = 'openai-tts';
  constructor(
    private readonly client: OpenAI,
    private readonly model: string,
    private readonly voice: string,
  ) {}

  async synthesize(text: string, signal?: AbortSignal): Promise<SynthesizedAudio> {
    const response = await this.client.audio.speech.create(
      { model: this.model, voice: this.voice, input: text, response_format: 'mp3' },
      { signal },
    );
    return { data: Buffer.from(await response.arrayBuffer()), mimeType: 'audio/mpeg' };
  }
}
