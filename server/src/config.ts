import { z } from 'zod';

const EnvSchema = z.object({
  PORT: z.coerce.number().int().positive().default(8787),
  HOST: z.string().default('0.0.0.0'),
  LOG_LEVEL: z.enum(['fatal', 'error', 'warn', 'info', 'debug', 'trace', 'silent']).default('info'),

  /** Which provider answers. `mock` needs no API keys and is used by tests and local demos. */
  LLM_PROVIDER: z.enum(['openai', 'anthropic', 'mock']).default('mock'),
  /** Speech-to-text and text-to-speech provider. */
  SPEECH_PROVIDER: z.enum(['openai', 'mock']).default('mock'),

  OPENAI_API_KEY: z.string().optional(),
  ANTHROPIC_API_KEY: z.string().optional(),

  OPENAI_LLM_MODEL: z.string().default('gpt-5.4-mini'),
  ANTHROPIC_LLM_MODEL: z.string().default('claude-haiku-5-5'),
  STT_MODEL: z.string().default('gpt-4o-mini-transcribe'),
  TTS_MODEL: z.string().default('gpt-4o-mini-tts'),
  TTS_VOICE: z.string().default('coral'),

  SYSTEM_PROMPT: z
    .string()
    .default(
      'You are VoxAI, a friendly voice assistant. Answer in short, natural spoken sentences. ' +
        'Avoid markdown, lists and code blocks because your reply is read aloud.',
    ),
  MAX_HISTORY_TURNS: z.coerce.number().int().positive().default(12),
  MAX_AUDIO_BYTES: z.coerce.number().int().positive().default(10 * 1024 * 1024),
  /** Number of sentences synthesised in parallel while the LLM keeps streaming. */
  TTS_CONCURRENCY: z.coerce.number().int().min(1).max(8).default(3),

  /** Delay between mock LLM tokens, to demo streaming and barge-in at a human pace. */
  MOCK_TOKEN_DELAY_MS: z.coerce.number().int().min(0).max(2000).default(15),

  /** Optional shared secret. When set, clients must send it as `?token=` or `Authorization: Bearer`. */
  AUTH_TOKEN: z.string().optional(),
  CORS_ORIGIN: z.string().default('*'),
});

export type Config = z.infer<typeof EnvSchema>;

export function loadConfig(env: NodeJS.ProcessEnv = process.env): Config {
  const parsed = EnvSchema.safeParse(env);
  if (!parsed.success) {
    const issues = parsed.error.issues.map((i) => `${i.path.join('.')}: ${i.message}`).join('; ');
    throw new Error(`Invalid environment configuration: ${issues}`);
  }
  const cfg = parsed.data;

  if ((cfg.LLM_PROVIDER === 'openai' || cfg.SPEECH_PROVIDER === 'openai') && !cfg.OPENAI_API_KEY) {
    throw new Error('OPENAI_API_KEY is required when LLM_PROVIDER or SPEECH_PROVIDER is "openai"');
  }
  if (cfg.LLM_PROVIDER === 'anthropic' && !cfg.ANTHROPIC_API_KEY) {
    throw new Error('ANTHROPIC_API_KEY is required when LLM_PROVIDER is "anthropic"');
  }
  return cfg;
}
