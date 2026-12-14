<div align="center">

# 🎙️ VoxAI: Real-time Voice AI Mobile Assistant

**Hold to talk, hear the answer while it is still being written.**

A React Native (Expo) voice assistant with a streaming Node.js backend.
Speech-to-text → streaming LLM → sentence-level text-to-speech, with barge-in, latency metrics and pluggable AI providers.

[![CI](https://github.com/akansha765/voxai-mobile-assistant/actions/workflows/ci.yml/badge.svg)](https://github.com/akansha765/voxai-mobile-assistant/actions/workflows/ci.yml)
![TypeScript](https://img.shields.io/badge/TypeScript-strict-3178C6?logo=typescript&logoColor=white)
![Expo](https://img.shields.io/badge/Expo-SDK%2058-000020?logo=expo&logoColor=white)
![React Native](https://img.shields.io/badge/React_Native-0.88-61DAFB?logo=react&logoColor=black)
![Fastify](https://img.shields.io/badge/Fastify-5-000000?logo=fastify&logoColor=white)
![License: MIT](https://img.shields.io/badge/License-MIT-green.svg)

</div>

<p align="center">
  <img src="docs/screenshots/01-home.webp" width="200" alt="Home screen" />
  <img src="docs/screenshots/02-listening.webp" width="200" alt="Listening" />
  <img src="docs/screenshots/03-speaking.webp" width="200" alt="Speaking with live captions" />
  <img src="docs/screenshots/05-interrupted.webp" width="200" alt="Barge-in" />
</p>
<p align="center"><sub>Screenshots of the app's web build running against the server in mock mode: hold-to-talk, listening, live captions while speaking, and barge-in.</sub></p>

---

## The problem

Most voice assistants built on large language models feel slow. The naive pipeline is:

> record → transcribe → **wait for the whole answer** → synthesise **the whole answer** → play

A five-sentence reply means several seconds of silence before the first word. Users talk over it, and the app either
ignores them or plays stale audio.

## The solution

VoxAI streams every stage and overlaps them:

- 🔤 **Text streams to the screen token by token** as the model writes.
- 🔊 **Speech starts after the first sentence.** A sentence chunker hands each finished sentence to text-to-speech
  while the model keeps generating. Up to 3 sentences are synthesised in parallel and still played in order.
- ✋ **Barge-in.** Tap while it speaks, or just start talking again. The server aborts the model and TTS requests
  mid-flight, and the app drops queued audio instantly.
- ⏱️ **Latency you can see.** Each answer shows time to first word, time to first audio and speech-to-text time.
- 🔌 **Pluggable providers.** OpenAI or Anthropic (Claude) for the model, OpenAI for speech, or **mock mode** to run
  everything with no API keys.

## Features

| Mobile app (Expo / React Native) | Server (Node.js / Fastify) |
| --- | --- |
| Press-and-hold mic with live level ring (metering) | WebSocket streaming protocol with zod validation |
| Streaming chat bubbles + live spoken captions | Speech-to-text, streaming LLM, sentence-level TTS |
| Ordered audio playback queue with gap handling | Bounded parallel TTS with ordered delivery |
| Tap-to-interrupt and talk-over barge-in | AbortSignal cancellation through every provider call |
| Auto-reconnect with exponential backoff + keep-alive | Rolling conversation memory (configurable) |
| Typed input as a fallback | Optional token auth, CORS, size limits, health check |
| Runs on iOS, Android and web | Docker image + docker-compose |

## Architecture

```mermaid
flowchart LR
    subgraph Phone["📱 Expo app"]
        MIC[Recorder] --> HOOK[useVoiceAssistant]
        HOOK <--> CLIENT[VoxClient]
        CLIENT --> QUEUE[PlaybackQueue] --> SPK[Speaker]
    end
    subgraph Server["🖥️ Node.js server"]
        WS["/v1/stream"] --> SESSION[VoiceSession]
        SESSION --> STT[Speech-to-text]
        SESSION --> LLM[LLM stream]
        LLM --> CHUNK[SentenceChunker] --> TTS[TTS ×3 parallel]
    end
    CLIENT <== WebSocket ==> WS
```

Full sequence diagrams and design decisions: **[docs/ARCHITECTURE.md](docs/ARCHITECTURE.md)**.
Wire protocol: **[docs/API.md](docs/API.md)**.

## Tech stack

- **Mobile:** Expo SDK 58, React Native 0.88, React 19, TypeScript (strict), expo-audio, expo-file-system, expo-haptics
- **Server:** Node.js 22, Fastify 5, @fastify/websocket, zod, OpenAI SDK, Anthropic SDK, pino logging
- **AI:** `gpt-4o-mini-transcribe` (speech-to-text), `gpt-5.4-mini` or `claude-haiku-5-5` (LLM), `gpt-4o-mini-tts` (voice). All configurable.
- **Quality:** Vitest (56 tests), ESLint, GitHub Actions CI, Docker

## Getting started

### Prerequisites

- Node.js 20+ (22 recommended)
- The [Expo Go](https://expo.dev/go) app on your phone, or an iOS simulator or Android emulator
- Optional: an OpenAI and/or Anthropic API key (mock mode works without them)

### 1. Run the server

```bash
cd server
npm install
cp .env.example .env        # mock mode by default, so no keys needed
npm run dev                 # ws://localhost:8787/v1/stream
```

To use real AI, edit `server/.env`:

```bash
LLM_PROVIDER=anthropic          # or openai
SPEECH_PROVIDER=openai
OPENAI_API_KEY=sk-...
ANTHROPIC_API_KEY=sk-ant-...
```

Or with Docker:

```bash
docker compose up --build
```

### 2. Run the app

```bash
cd mobile
npm install
cp .env.example .env
# set EXPO_PUBLIC_VOXAI_URL to ws://<your-computer-LAN-IP>:8787/v1/stream
npx expo start
```

Scan the QR code with Expo Go (Android) or the Camera app (iOS). Phone and computer must be on the same Wi-Fi network.
You can also change the server URL at runtime from the ⚙︎ settings screen. Press `w` in the Expo CLI to try the web build.

> **Tip:** with `MOCK_TOKEN_DELAY_MS=140` in mock mode, answers stream slowly enough to try barge-in.

## Testing

```bash
cd server && npm test     # 34 tests: chunker, pipeline ordering/concurrency/cancel, WebSocket end-to-end
cd mobile && npm test     # 22 tests: reconnecting client, playback queue, UI state machine
```

Highlights:

- **End-to-end WebSocket tests** spin up the real server and check the full voice turn, conversation memory,
  cancel, barge-in, auth, size limits and malformed frames.
- **Pipeline tests** check that audio stays in order when later sentences finish first, that TTS starts before
  the LLM finishes, that the concurrency limit holds, and that nothing is emitted after an abort.
- **Client tests** use a fake socket and fake timers to check backoff, offline queueing and the auth-failure stop.

CI runs lint, typecheck, tests and a production build for both packages, bundles the app for Android and iOS,
and builds and smoke-tests the Docker image.

## Configuration

| Variable | Default | Description |
| --- | --- | --- |
| `LLM_PROVIDER` | `mock` | `openai`, `anthropic` or `mock` |
| `SPEECH_PROVIDER` | `mock` | `openai` or `mock` |
| `OPENAI_LLM_MODEL` | `gpt-5.4-mini` | Chat model when `LLM_PROVIDER=openai` |
| `ANTHROPIC_LLM_MODEL` | `claude-haiku-5-5` | Model when `LLM_PROVIDER=anthropic` |
| `STT_MODEL` / `TTS_MODEL` / `TTS_VOICE` | `gpt-4o-mini-transcribe` / `gpt-4o-mini-tts` / `coral` | Speech models and voice |
| `TTS_CONCURRENCY` | `3` | Sentences synthesised in parallel |
| `MAX_HISTORY_TURNS` | `12` | Conversation memory |
| `MAX_AUDIO_BYTES` | `10485760` | Upload limit per utterance |
| `AUTH_TOKEN` | none | Shared secret required from clients |
| `SYSTEM_PROMPT` | voice-friendly default | Assistant persona |

See [`server/.env.example`](server/.env.example) for everything.

## Project structure

```
voxai-mobile-assistant/
├── mobile/                 Expo React Native app
│   ├── App.tsx
│   ├── src/hooks/          useVoiceAssistant (recorder + socket + playback)
│   ├── src/lib/            VoxClient, PlaybackQueue, assistantReducer (pure TS, unit-tested)
│   ├── src/audio/          expo-audio output and recording helpers (+ web variants)
│   └── src/components/     MicButton, ChatBubble, TopBar, SettingsModal
├── server/                 Fastify WebSocket server
│   ├── src/pipeline/       voicePipeline, sentenceChunker
│   ├── src/providers/      openai, anthropic, mock
│   ├── src/session/        voiceSession, conversation
│   └── test/
├── docs/                   ARCHITECTURE.md, API.md, screenshots
├── docker-compose.yml
└── .github/workflows/ci.yml
```

## Roadmap

- [ ] Voice activity detection for hands-free mode (no button)
- [ ] Stream microphone audio in chunks for real-time transcription
- [ ] Tool calling (weather, calendar) with spoken confirmations
- [ ] Persist conversations on device
- [ ] On-device wake word

## License

[MIT](LICENSE) © Akansha Yatta
