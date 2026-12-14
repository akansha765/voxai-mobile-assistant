import { randomUUID } from 'node:crypto';
import type { Config } from '../config.js';
import { isAbortError, PipelineError, runTurn } from '../pipeline/voicePipeline.js';
import { ClientMessage, type ErrorCode, type ServerMessage } from '../protocol.js';
import type { Providers } from '../providers/types.js';
import { Conversation } from './conversation.js';

export interface SessionLogger {
  info(obj: object, msg?: string): void;
  warn(obj: object, msg?: string): void;
  error(obj: object, msg?: string): void;
}

/**
 * One connected client. Owns the conversation history and at most one
 * in-flight turn; new input or `response.cancel` interrupts it (barge-in).
 */
export class VoiceSession {
  readonly id = randomUUID();
  private readonly conversation: Conversation;
  private systemPrompt: string;
  private current?: { turnId: string; controller: AbortController; done: Promise<void> };
  private closed = false;
  private generation = 0;

  constructor(
    private readonly cfg: Config,
    private readonly providers: Providers,
    private readonly send: (msg: ServerMessage) => void,
    private readonly log: SessionLogger,
  ) {
    this.conversation = new Conversation(cfg.MAX_HISTORY_TURNS);
    this.systemPrompt = cfg.SYSTEM_PROMPT;
  }

  ready(): void {
    this.send({
      type: 'session.ready',
      sessionId: this.id,
      llm: this.providers.llm.name,
      stt: this.providers.stt.name,
      tts: this.providers.tts.name,
    });
  }

  /** Handles one raw frame from the socket. Never throws. */
  async handleRaw(raw: string): Promise<void> {
    let json: unknown;
    try {
      json = JSON.parse(raw);
    } catch {
      return this.error('bad_request', 'Frame is not valid JSON');
    }
    const parsed = ClientMessage.safeParse(json);
    if (!parsed.success) {
      return this.error('bad_request', parsed.error.issues.map((i) => i.message).join('; '));
    }
    await this.handle(parsed.data);
  }

  async handle(msg: ClientMessage): Promise<void> {
    switch (msg.type) {
      case 'session.start':
        if (msg.systemPrompt) this.systemPrompt = msg.systemPrompt;
        return this.ready();
      case 'ping':
        return this.send({ type: 'pong', t: msg.t });
      case 'response.cancel':
        return this.cancelCurrent();
      case 'session.reset':
        await this.cancelCurrent();
        this.conversation.reset();
        return;
      case 'text.input':
        return this.startTurn({ kind: 'text', text: msg.text });
      case 'audio.commit': {
        const data = Buffer.from(msg.audio, 'base64');
        if (data.byteLength === 0) return this.error('bad_request', 'Audio payload is empty');
        if (data.byteLength > this.cfg.MAX_AUDIO_BYTES) {
          return this.error('audio_too_large', `Audio exceeds ${this.cfg.MAX_AUDIO_BYTES} bytes`);
        }
        return this.startTurn({ kind: 'audio', data, mimeType: msg.mimeType });
      }
    }
  }

  async close(): Promise<void> {
    this.closed = true;
    await this.cancelCurrent(false);
  }

  private async cancelCurrent(notify = true): Promise<void> {
    const cur = this.current;
    if (!cur) return;
    cur.controller.abort();
    await cur.done;
    if (notify && !this.closed) this.send({ type: 'response.cancelled', turnId: cur.turnId });
  }

  private async startTurn(
    input: { kind: 'text'; text: string } | { kind: 'audio'; data: Buffer; mimeType: string },
  ): Promise<void> {
    // Barge-in: a new utterance interrupts whatever is still being spoken.
    const generation = ++this.generation;
    await this.cancelCurrent();
    // If an even newer input arrived while we were cancelling, let that one win.
    if (generation !== this.generation || this.closed) return;

    const turnId = randomUUID();
    const controller = new AbortController();
    let resolveDone!: () => void;
    const done = new Promise<void>((r) => (resolveDone = r));
    this.current = { turnId, controller, done };

    try {
      await this.executeTurn(turnId, input, controller.signal);
    } finally {
      if (this.current?.turnId === turnId) this.current = undefined;
      resolveDone();
    }
  }

  private async executeTurn(
    turnId: string,
    input: { kind: 'text'; text: string } | { kind: 'audio'; data: Buffer; mimeType: string },
    signal: AbortSignal,
  ): Promise<void> {
    const startedAt = Date.now();
    let userText: string;
    let sttMs = 0;

    if (input.kind === 'audio') {
      try {
        userText = await this.providers.stt.transcribe({ data: input.data, mimeType: input.mimeType }, signal);
      } catch (err) {
        if (signal.aborted || isAbortError(err)) return;
        this.log.error({ err, turnId }, 'speech-to-text failed');
        return this.error('stt_failed', 'Could not transcribe audio', turnId);
      }
      sttMs = Date.now() - startedAt;
      if (!userText) return this.error('empty_transcript', 'No speech detected', turnId);
    } else {
      userText = input.text;
    }

    if (signal.aborted) return;
    this.send({ type: 'transcript.final', turnId, text: userText });
    this.conversation.addUser(userText);

    let partial = '';
    try {
      const result = await runTurn({
        turnId,
        system: this.systemPrompt,
        history: this.conversation.history(),
        llm: this.providers.llm,
        tts: this.providers.tts,
        ttsConcurrency: this.cfg.TTS_CONCURRENCY,
        signal,
        sttMs,
        startedAt,
        emit: (m) => {
          if (m.type === 'response.text.delta') partial += m.delta;
          if (!signal.aborted) this.send(m);
        },
      });
      this.conversation.addAssistant(result.text);
      this.send({ type: 'response.completed', turnId, text: result.text, latency: result.latency });
      this.log.info({ turnId, latency: result.latency }, 'turn completed');
    } catch (err) {
      if (signal.aborted || isAbortError(err)) {
        // Keep what the user actually heard, so follow-ups still make sense.
        if (partial.trim()) this.conversation.addAssistant(partial.trim() + ' …');
        else this.conversation.dropDanglingUser();
        return;
      }
      this.conversation.dropDanglingUser();
      const code: ErrorCode = err instanceof PipelineError ? err.code : 'internal';
      this.log.error({ err, turnId }, 'turn failed');
      this.error(code, err instanceof Error ? err.message : 'Unexpected error', turnId);
    }
  }

  private error(code: ErrorCode, message: string, turnId?: string): void {
    if (!this.closed) this.send({ type: 'error', code, message, ...(turnId ? { turnId } : {}) });
  }
}
