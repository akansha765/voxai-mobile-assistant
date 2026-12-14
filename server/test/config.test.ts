import { describe, expect, it } from 'vitest';
import { loadConfig } from '../src/config.js';
import { toneWav } from '../src/providers/mock.js';
import { extensionForMime } from '../src/providers/openai.js';

describe('loadConfig', () => {
  it('defaults to mock providers so the server runs without keys', () => {
    const cfg = loadConfig({});
    expect(cfg.LLM_PROVIDER).toBe('mock');
    expect(cfg.SPEECH_PROVIDER).toBe('mock');
    expect(cfg.PORT).toBe(8787);
  });

  it('requires an OpenAI key for OpenAI providers', () => {
    expect(() => loadConfig({ LLM_PROVIDER: 'openai' })).toThrow(/OPENAI_API_KEY/);
    expect(() => loadConfig({ SPEECH_PROVIDER: 'openai' })).toThrow(/OPENAI_API_KEY/);
  });

  it('requires an Anthropic key for the Anthropic provider', () => {
    expect(() => loadConfig({ LLM_PROVIDER: 'anthropic' })).toThrow(/ANTHROPIC_API_KEY/);
    expect(loadConfig({ LLM_PROVIDER: 'anthropic', ANTHROPIC_API_KEY: 'x' }).LLM_PROVIDER).toBe('anthropic');
  });

  it('rejects invalid values', () => {
    expect(() => loadConfig({ LLM_PROVIDER: 'nope' })).toThrow(/Invalid environment/);
  });
});

describe('toneWav', () => {
  it('produces a valid PCM WAV header', () => {
    const wav = toneWav(0.5);
    expect(wav.toString('ascii', 0, 4)).toBe('RIFF');
    expect(wav.toString('ascii', 8, 12)).toBe('WAVE');
    expect(wav.readUInt32LE(24)).toBe(16000);
    expect(wav.readUInt32LE(40)).toBe(16000); // 0.5 s * 16 kHz * 2 bytes
    expect(wav.length).toBe(44 + 16000);
  });
});

describe('extensionForMime', () => {
  it('maps recorder mime types to file extensions Whisper accepts', () => {
    expect(extensionForMime('audio/m4a')).toBe('m4a');
    expect(extensionForMime('audio/webm;codecs=opus')).toBe('webm');
    expect(extensionForMime('audio/x-wav')).toBe('wav');
    expect(extensionForMime('application/unknown')).toBe('m4a');
  });
});
