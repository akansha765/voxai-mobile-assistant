import Anthropic from '@anthropic-ai/sdk';
import OpenAI from 'openai';
import type { Config } from '../config.js';
import { AnthropicLlm } from './anthropic.js';
import { MockLlm, MockStt, MockTts } from './mock.js';
import { OpenAiLlm, OpenAiStt, OpenAiTts } from './openai.js';
import type { LlmProvider, Providers } from './types.js';

export function createProviders(cfg: Config): Providers {
  const openai = cfg.OPENAI_API_KEY ? new OpenAI({ apiKey: cfg.OPENAI_API_KEY }) : undefined;

  let llm: LlmProvider;
  switch (cfg.LLM_PROVIDER) {
    case 'openai':
      llm = new OpenAiLlm(openai!, cfg.OPENAI_LLM_MODEL);
      break;
    case 'anthropic':
      llm = new AnthropicLlm(new Anthropic({ apiKey: cfg.ANTHROPIC_API_KEY }), cfg.ANTHROPIC_LLM_MODEL);
      break;
    default:
      llm = new MockLlm(cfg.MOCK_TOKEN_DELAY_MS);
  }

  if (cfg.SPEECH_PROVIDER === 'openai') {
    return {
      llm,
      stt: new OpenAiStt(openai!, cfg.STT_MODEL),
      tts: new OpenAiTts(openai!, cfg.TTS_MODEL, cfg.TTS_VOICE),
    };
  }
  return { llm, stt: new MockStt(), tts: new MockTts() };
}

export type { Providers } from './types.js';
