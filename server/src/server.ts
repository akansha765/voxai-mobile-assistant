import cors from '@fastify/cors';
import websocket from '@fastify/websocket';
import Fastify, { type FastifyInstance, type FastifyRequest } from 'fastify';
import { timingSafeEqual } from 'node:crypto';
import type { Config } from './config.js';
import type { ServerMessage } from './protocol.js';
import type { Providers } from './providers/types.js';
import { VoiceSession } from './session/voiceSession.js';

export interface BuildOptions {
  config: Config;
  providers: Providers;
  logger?: boolean | object;
}

export async function buildServer({ config, providers, logger }: BuildOptions): Promise<FastifyInstance> {
  const app = Fastify({
    logger: logger ?? { level: config.LOG_LEVEL },
    bodyLimit: config.MAX_AUDIO_BYTES * 2,
  });

  await app.register(cors, { origin: config.CORS_ORIGIN === '*' ? true : config.CORS_ORIGIN.split(',') });
  await app.register(websocket, { options: { maxPayload: Math.ceil(config.MAX_AUDIO_BYTES * 1.4) + 4096 } });

  const sessions = new Set<VoiceSession>();

  app.get('/health', async () => ({
    status: 'ok',
    providers: { llm: providers.llm.name, stt: providers.stt.name, tts: providers.tts.name },
    activeSessions: sessions.size,
  }));

  app.get('/v1/stream', { websocket: true }, (socket, req) => {
    if (!isAuthorized(req, config.AUTH_TOKEN)) {
      socket.send(JSON.stringify({ type: 'error', code: 'unauthorized', message: 'Invalid or missing token' }));
      socket.close(4401, 'unauthorized');
      return;
    }

    const send = (msg: ServerMessage) => {
      if (socket.readyState === socket.OPEN) socket.send(JSON.stringify(msg));
    };
    const session = new VoiceSession(config, providers, send, req.log);
    sessions.add(session);
    req.log.info({ sessionId: session.id }, 'session opened');

    // Frames are handled as they arrive so a cancel or a new utterance can interrupt
    // a turn that is still streaming (barge-in). The session serialises turns itself.
    socket.on('message', (data: Buffer) => {
      void session.handleRaw(data.toString('utf8'));
    });

    socket.on('close', () => {
      sessions.delete(session);
      void session.close();
      req.log.info({ sessionId: session.id }, 'session closed');
    });

    session.ready();
  });

  return app;
}

function isAuthorized(req: FastifyRequest, token: string | undefined): boolean {
  if (!token) return true;
  const query = req.query as Record<string, string | undefined>;
  const header = req.headers.authorization?.replace(/^Bearer\s+/i, '');
  const given = query.token ?? header;
  if (!given) return false;
  const a = Buffer.from(given);
  const b = Buffer.from(token);
  return a.length === b.length && timingSafeEqual(a, b);
}
