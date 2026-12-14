# API reference

## HTTP

### `GET /health`

```json
{ "status": "ok", "providers": { "llm": "openai-llm", "stt": "openai-stt", "tts": "openai-tts" }, "activeSessions": 2 }
```

## WebSocket `GET /v1/stream`

Every frame is a JSON object with a `type` field.

**Authentication:** when the server sets `AUTH_TOKEN`, connect with `?token=<token>` or an
`Authorization: Bearer <token>` header. A wrong or missing token gets an `unauthorized` error and close code `4401`.

### Client → server

| Type | Fields | Description |
| --- | --- | --- |
| `session.start` | `systemPrompt?` | Optional. Overrides the default system prompt (persona). The server replies with `session.ready`. |
| `audio.commit` | `audio` (base64), `mimeType` (default `audio/m4a`) | One complete utterance. Starts a turn and interrupts any turn in progress. |
| `text.input` | `text` | Typed message. Same as audio but skips speech-to-text. |
| `response.cancel` | none | Stop the current answer (barge-in). The server replies with `response.cancelled`. |
| `session.reset` | none | Cancel and clear the conversation history. |
| `ping` | `t?` | Keep-alive. The server echoes it back as `pong`. |

### Server → client

| Type | Fields | Description |
| --- | --- | --- |
| `session.ready` | `sessionId`, `llm`, `stt`, `tts` | Sent on connect and after `session.start`. |
| `transcript.final` | `turnId`, `text` | What the user said (or typed). |
| `response.started` | `turnId` | The model has been called. |
| `response.text.delta` | `turnId`, `delta` | A streamed piece of the answer. |
| `response.audio.chunk` | `turnId`, `seq`, `text`, `audio` (base64), `mimeType` | Speech for one sentence. Play in `seq` order. |
| `response.completed` | `turnId`, `text`, `latency` | The full answer and timing metrics (see below). |
| `response.cancelled` | `turnId` | The turn was interrupted. |
| `pong` | `t?` | Reply to `ping`. |
| `error` | `code`, `message`, `turnId?` | See error codes. |

`latency` = `{ sttMs, firstTokenMs, firstAudioMs, totalMs }`, all in milliseconds from the start of the turn.

### Error codes

| Code | Meaning |
| --- | --- |
| `bad_request` | Frame is not valid JSON or fails validation. |
| `unauthorized` | Missing or wrong token. |
| `audio_too_large` | Audio exceeds `MAX_AUDIO_BYTES`. |
| `empty_transcript` | Speech-to-text returned nothing (silence). |
| `stt_failed` / `llm_failed` / `tts_failed` | A provider call failed. |
| `internal` | Unexpected server error. |

### Example session

```text
→ {"type":"session.start"}
← {"type":"session.ready","sessionId":"…","llm":"anthropic-llm","stt":"openai-stt","tts":"openai-tts"}
→ {"type":"audio.commit","audio":"AAAAHGZ0eXBNNEEg…","mimeType":"audio/m4a"}
← {"type":"transcript.final","turnId":"t1","text":"What's a good name for a cat?"}
← {"type":"response.started","turnId":"t1"}
← {"type":"response.text.delta","turnId":"t1","delta":"How "}
← {"type":"response.text.delta","turnId":"t1","delta":"about "}
…
← {"type":"response.audio.chunk","turnId":"t1","seq":0,"text":"How about Mango?","audio":"SUQz…","mimeType":"audio/mpeg"}
← {"type":"response.audio.chunk","turnId":"t1","seq":1,"text":"It's short, warm and easy to call out.","audio":"SUQz…","mimeType":"audio/mpeg"}
← {"type":"response.completed","turnId":"t1","text":"How about Mango? It's short, warm and easy to call out.","latency":{"sttMs":310,"firstTokenMs":720,"firstAudioMs":1180,"totalMs":2050}}
```

The latency values in this example are illustrative.

### Quick test from a terminal

```bash
npx wscat -c ws://localhost:8787/v1/stream
> {"type":"text.input","text":"Hello!"}
```
