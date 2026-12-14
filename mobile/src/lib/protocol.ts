/**
 * Wire protocol shared with the VoxAI server (server/src/protocol.ts).
 * Kept as plain types so the app has no runtime dependency on the server.
 */

export type ClientMessage =
  | { type: 'session.start'; systemPrompt?: string }
  | { type: 'audio.commit'; audio: string; mimeType: string }
  | { type: 'text.input'; text: string }
  | { type: 'response.cancel' }
  | { type: 'session.reset' }
  | { type: 'ping'; t?: number };

export interface LatencyMetrics {
  sttMs: number;
  firstTokenMs: number;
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

export function parseServerMessage(raw: unknown): ServerMessage | null {
  if (typeof raw !== 'string') return null;
  try {
    const msg = JSON.parse(raw) as { type?: unknown };
    return typeof msg?.type === 'string' ? (msg as ServerMessage) : null;
  } catch {
    return null;
  }
}
