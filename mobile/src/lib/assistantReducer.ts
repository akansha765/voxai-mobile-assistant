import type { ConnectionState } from './VoxClient';
import type { LatencyMetrics, ServerMessage } from './protocol';

export type AssistantStatus = 'idle' | 'listening' | 'transcribing' | 'thinking' | 'speaking';

export interface ChatItem {
  id: string;
  role: 'user' | 'assistant';
  text: string;
  /** True while the assistant is still streaming this message. */
  streaming?: boolean;
  interrupted?: boolean;
  latency?: LatencyMetrics;
}

export interface AssistantState {
  connection: ConnectionState;
  status: AssistantStatus;
  items: ChatItem[];
  activeTurnId?: string;
  /** Text of the sentence currently being spoken, for captions. */
  speakingText?: string;
  error?: string;
  providers?: { llm: string; stt: string; tts: string };
}

export type AssistantAction =
  | { type: 'server'; msg: ServerMessage }
  | { type: 'connection'; state: ConnectionState }
  | { type: 'listening.start' }
  | { type: 'listening.stop' }
  | { type: 'listening.cancel' }
  | { type: 'text.sent'; text: string; localId: string }
  | { type: 'speaking'; text: string }
  | { type: 'playback.drained'; turnId: string }
  | { type: 'interrupt' }
  | { type: 'error'; message: string }
  | { type: 'clear' };

export const initialAssistantState: AssistantState = {
  connection: 'idle',
  status: 'idle',
  items: [],
};

const FRIENDLY_ERRORS: Record<string, string> = {
  empty_transcript: "I didn't catch that. Try holding the button a little longer.",
  audio_too_large: 'That recording was too long. Try a shorter question.',
  stt_failed: 'Speech recognition failed. Please try again.',
  llm_failed: 'The AI model is unavailable right now.',
  tts_failed: "I couldn't generate speech for that answer.",
  unauthorized: 'The server rejected the access token.',
};

function updateAssistant(items: ChatItem[], turnId: string, fn: (item: ChatItem) => ChatItem): ChatItem[] {
  const id = `a-${turnId}`;
  const idx = items.findIndex((i) => i.id === id);
  if (idx === -1) return [...items, fn({ id, role: 'assistant', text: '', streaming: true })];
  const copy = items.slice();
  copy[idx] = fn(copy[idx]!);
  return copy;
}

/** Pure state machine behind the voice screen; fully unit-tested. */
export function assistantReducer(state: AssistantState, action: AssistantAction): AssistantState {
  switch (action.type) {
    case 'connection':
      return { ...state, connection: action.state };
    case 'listening.start':
      return { ...state, status: 'listening', error: undefined, speakingText: undefined };
    case 'listening.stop':
      return { ...state, status: 'transcribing' };
    case 'listening.cancel':
      return { ...state, status: 'idle' };
    case 'text.sent':
      return {
        ...state,
        status: 'thinking',
        error: undefined,
        items: [...state.items, { id: action.localId, role: 'user', text: action.text }],
      };
    case 'speaking':
      return { ...state, status: 'speaking', speakingText: action.text };
    case 'playback.drained':
      if (action.turnId !== state.activeTurnId) return state;
      return { ...state, status: 'idle', speakingText: undefined, activeTurnId: undefined };
    case 'interrupt': {
      const turnId = state.activeTurnId;
      return {
        ...state,
        status: 'idle',
        speakingText: undefined,
        activeTurnId: undefined,
        items: turnId
          ? updateAssistant(state.items, turnId, (i) => ({ ...i, streaming: false, interrupted: true }))
          : state.items,
      };
    }
    case 'error':
      return { ...state, status: 'idle', error: action.message };
    case 'clear':
      return { ...state, items: [], status: 'idle', activeTurnId: undefined, speakingText: undefined, error: undefined };
    case 'server':
      return reduceServer(state, action.msg);
  }
}

function reduceServer(state: AssistantState, msg: ServerMessage): AssistantState {
  switch (msg.type) {
    case 'session.ready':
      return { ...state, providers: { llm: msg.llm, stt: msg.stt, tts: msg.tts } };
    case 'transcript.final': {
      // A typed message is already in the list; a spoken one appears now.
      const last = state.items.at(-1);
      const alreadyShown = last?.role === 'user' && last.text === msg.text;
      return {
        ...state,
        status: 'thinking',
        activeTurnId: msg.turnId,
        items: alreadyShown ? state.items : [...state.items, { id: `u-${msg.turnId}`, role: 'user', text: msg.text }],
      };
    }
    case 'response.started':
      return { ...state, activeTurnId: msg.turnId, status: 'thinking' };
    case 'response.text.delta':
      if (msg.turnId !== state.activeTurnId) return state;
      return { ...state, items: updateAssistant(state.items, msg.turnId, (i) => ({ ...i, text: i.text + msg.delta })) };
    case 'response.completed':
      return {
        ...state,
        items: updateAssistant(state.items, msg.turnId, (i) => ({
          ...i,
          text: msg.text || i.text,
          streaming: false,
          latency: msg.latency,
        })),
      };
    case 'response.cancelled':
      return {
        ...state,
        items: updateAssistant(state.items, msg.turnId, (i) => ({ ...i, streaming: false, interrupted: true })),
      };
    case 'error':
      return {
        ...state,
        status: 'idle',
        activeTurnId: msg.turnId === state.activeTurnId ? undefined : state.activeTurnId,
        error: FRIENDLY_ERRORS[msg.code] ?? msg.message,
      };
    default:
      return state;
  }
}
