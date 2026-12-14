# Architecture

VoxAI is a push-to-talk voice assistant. The design goal is **low time-to-first-audio**: the user should
hear the start of the answer while the model is still writing the rest of it.

## System overview

```mermaid
flowchart LR
    subgraph Phone["📱 Expo React Native app"]
        MIC[expo-audio recorder<br/>AAC / m4a] --> HOOK[useVoiceAssistant]
        HOOK <--> CLIENT[VoxClient<br/>WebSocket + reconnect]
        CLIENT --> REDUCER[assistantReducer<br/>UI state machine]
        CLIENT --> QUEUE[PlaybackQueue<br/>ordered by seq]
        QUEUE --> SPK[expo-audio player]
    end

    subgraph Server["🖥️ Node.js server (Fastify)"]
        WS["/v1/stream"] --> SESSION[VoiceSession<br/>history · barge-in]
        SESSION --> STT[Speech-to-text<br/>gpt-4o-mini-transcribe]
        SESSION --> PIPE[runTurn pipeline]
        PIPE --> LLM[LLM stream<br/>OpenAI · Anthropic]
        PIPE --> CHUNK[SentenceChunker]
        CHUNK --> TTS[Text-to-speech<br/>bounded parallelism]
    end

    CLIENT <== JSON frames ==> WS
```

## One voice turn

```mermaid
sequenceDiagram
    autonumber
    participant U as User
    participant A as App
    participant S as Server
    participant STT as Speech-to-text
    participant L as LLM
    participant T as Text-to-speech

    U->>A: hold mic, speak, release
    A->>S: audio.commit (base64 m4a)
    S->>STT: transcribe
    STT-->>S: "What's the weather like?"
    S-->>A: transcript.final
    S->>L: stream(history + question)
    loop every token
        L-->>S: delta
        S-->>A: response.text.delta
    end
    Note over S: sentence 1 complete → TTS starts<br/>while the LLM keeps writing
    S->>T: synthesize(sentence 1)
    S->>T: synthesize(sentence 2)
    T-->>S: mp3 (sentence 1)
    S-->>A: response.audio.chunk seq=0
    A->>U: 🔊 plays sentence 1
    T-->>S: mp3 (sentence 2)
    S-->>A: response.audio.chunk seq=1
    S-->>A: response.completed (+ latency metrics)
    A->>U: 🔊 plays sentence 2
```

## Key design decisions

| Decision | Why |
| --- | --- |
| **Sentence-level TTS pipelining** | Waiting for the full answer adds seconds of silence. `SentenceChunker` emits each sentence as soon as it ends, and the first one early at a clause break, so speech starts after roughly one sentence of generation. |
| **Bounded parallel TTS, ordered output** | Sentences are synthesised concurrently (default 3 at a time) but emitted strictly in order through a promise chain, so audio never plays out of sequence. |
| **Barge-in everywhere** | A new utterance or `response.cancel` aborts the turn with an `AbortSignal` that flows into the LLM and TTS HTTP requests. The client also drops queued audio from the old turn immediately. Partial answers are kept in history with "…" so follow-ups still make sense. |
| **Provider interfaces + mock mode** | `SttProvider`, `LlmProvider` and `TtsProvider` are small interfaces. OpenAI and Anthropic implement them, and mock providers let the whole stack (and CI) run without API keys. |
| **Pure, tested core on the client** | The WebSocket client, playback queue and UI reducer are plain TypeScript with no React Native imports, so they are unit-tested in Node. Platform code is a thin layer (`ExpoAudioOutput`, `readRecording`) with `.web.ts` variants for the browser build. |
| **WebSocket, not HTTP streaming** | One connection carries both directions: audio up, text and audio down, plus cancel and keep-alive. The client reconnects with exponential backoff and replays queued frames. |

## Folder layout

```
server/
  src/
    config.ts                 env validation (zod)
    protocol.ts               wire protocol (zod schemas + types)
    server.ts                 Fastify app, /health, /v1/stream, auth
    session/voiceSession.ts   per-connection state, barge-in, error mapping
    session/conversation.ts   rolling chat history
    pipeline/voicePipeline.ts LLM → chunker → TTS orchestration
    pipeline/sentenceChunker.ts
    providers/                openai.ts · anthropic.ts · mock.ts
  test/                       unit + WebSocket end-to-end tests
mobile/
  App.tsx                     the voice screen
  src/hooks/useVoiceAssistant.ts
  src/lib/                    VoxClient · PlaybackQueue · assistantReducer (pure TS, tested)
  src/audio/                  expo-audio output + recording helpers (+ .web.ts variants)
  src/components/             MicButton · ChatBubble · TopBar · SettingsModal
  test/
```

## Latency metrics

Every `response.completed` frame carries:

- `sttMs`: speech-to-text duration
- `firstTokenMs`: turn start → first LLM token
- `firstAudioMs`: turn start → first audio chunk ready (the number users feel)
- `totalMs`: turn start → last chunk sent

The app shows these under each answer, which makes it easy to compare models and voices.
