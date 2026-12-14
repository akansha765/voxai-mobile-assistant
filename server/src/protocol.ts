import { z } from 'zod';

/**
 * WebSocket protocol between the VoxAI app and the server.
 * Every frame is a JSON object with a `type` field. See docs/API.md.
 */

// ---------- client -> server ----------

export const SessionStart = z.object({
  type: z.literal('session.start'),
  /** Optional override of the default system prompt (e.g. a persona chosen in the app). */
  systemPrompt: z.string().max(4000).optional(),
});

export const AudioCommit = z.object({
  type: z.literal('audio.commit'),
  /** Base64-encoded audio of one complete utterance. */
  audio: z.string().min(1),
  mimeType: z.string().default('audio/m4a'),
});

export const TextInput = z.object({
  type: z.literal('text.input'),
  text: z.string().trim().min(1).max(4000),
});

export const ResponseCancel = z.object({ type: z.literal('response.cancel') });
export const SessionReset = z.object({ type: z.literal('session.reset') });
export const Ping = z.object({ type: z.literal('ping'), t: z.number().optional() });

export const ClientMessage = z.discriminatedUnion('type', [
  SessionStart,
  AudioCommit,
  TextInput,
  ResponseCancel,
  SessionReset,
  Ping,
]);
export type ClientMessage = z.infer<typeof ClientMessage>;

// ---------- server -> client ----------

export interface LatencyMetrics {
  /** Speech-to-text time (0 for text input). */
  sttMs: number;
  /** From turn start to the first LLM token. */
  firstTokenMs: number;
  /** From turn start to the first audio chunk being ready. */
  firstAudioMs: number;
  totalMs: number;
}

export type ErrorCode =
  | 'bad_request'
  | 'unauthorized'
  | 'audio_too_large'
  | 'empty_transcript'
  | 'stt_failed'
  | 'llm_failed'
  | 'tts_failed'
  | 'internal';

export type ServerMessage =
  | { type: 'session.ready'; sessionId: string; llm: string; stt: string; tts: string }
  | { type: 'transcript.final'; turnId: string; text: string }
  | { type: 'response.started'; turnId: string }
  | { type: 'response.text.delta'; turnId: string; delta: string }
  | { type: 'response.audio.chunk'; turnId: string; seq: number; text: string; audio: string; mimeType: string }
  | { type: 'response.completed'; turnId: string; text: string; latency: LatencyMetrics }
  | { type: 'response.cancelled'; turnId: string }
  | { type: 'pong'; t?: number }
  | { type: 'error'; code: ErrorCode; message: string; turnId?: string };
