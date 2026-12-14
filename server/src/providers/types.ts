export type ChatRole = 'user' | 'assistant';

export interface ChatMessage {
  role: ChatRole;
  content: string;
}

export interface AudioInput {
  /** Raw encoded audio bytes (m4a/aac, wav, webm, mp3 …). */
  data: Buffer;
  mimeType: string;
}

export interface SttProvider {
  readonly name: string;
  transcribe(audio: AudioInput, signal?: AbortSignal): Promise<string>;
}

export interface LlmStreamRequest {
  system: string;
  messages: ChatMessage[];
  signal?: AbortSignal;
}

export interface LlmProvider {
  readonly name: string;
  /** Yields text deltas as soon as the model produces them. */
  stream(req: LlmStreamRequest): AsyncIterable<string>;
}

export interface SynthesizedAudio {
  data: Buffer;
  mimeType: string;
}

export interface TtsProvider {
  readonly name: string;
  synthesize(text: string, signal?: AbortSignal): Promise<SynthesizedAudio>;
}

export interface Providers {
  stt: SttProvider;
  llm: LlmProvider;
  tts: TtsProvider;
}
