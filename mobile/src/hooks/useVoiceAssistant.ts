import {
  RecordingPresets,
  requestRecordingPermissionsAsync,
  setAudioModeAsync,
  useAudioRecorder,
  useAudioRecorderState,
} from 'expo-audio';
import * as Haptics from 'expo-haptics';
import { useCallback, useEffect, useMemo, useReducer, useRef } from 'react';
import { ExpoAudioOutput } from '../audio/ExpoAudioOutput';
import { readRecordingBase64, RECORDING_MIME } from '../audio/readRecording';
import { MIN_RECORDING_MS, SERVER_TOKEN } from '../config';
import { assistantReducer, initialAssistantState } from '../lib/assistantReducer';
import { PlaybackQueue } from '../lib/PlaybackQueue';
import { VoxClient } from '../lib/VoxClient';

/**
 * Wires the pieces together:
 *   expo-audio recorder ─► VoxClient (WebSocket) ─► reducer (UI state)
 *                                   └──────────────► PlaybackQueue ─► expo-audio player
 */
export function useVoiceAssistant(serverUrl: string) {
  const [state, dispatch] = useReducer(assistantReducer, initialAssistantState);
  const recorder = useAudioRecorder({ ...RecordingPresets.HIGH_QUALITY, isMeteringEnabled: true });
  const recorderState = useAudioRecorderState(recorder, 80);
  const recordingStartedAt = useRef(0);
  const activeTurn = useRef<string | undefined>(undefined);

  const output = useMemo(() => new ExpoAudioOutput(), []);
  const queue = useMemo(() => new PlaybackQueue(output), [output]);
  const client = useMemo(() => new VoxClient({ url: serverUrl, token: SERVER_TOKEN }), [serverUrl]);

  useEffect(() => {
    activeTurn.current = state.activeTurnId;
  }, [state.activeTurnId]);

  // Audio session + microphone permission.
  useEffect(() => {
    void (async () => {
      const perm = await requestRecordingPermissionsAsync();
      if (!perm.granted) dispatch({ type: 'error', message: 'Microphone permission is needed to talk to VoxAI.' });
      await setAudioModeAsync({ allowsRecording: true, playsInSilentMode: true });
    })();
  }, []);

  // Socket lifecycle.
  useEffect(() => {
    const offState = client.onStateChange((s) => dispatch({ type: 'connection', state: s }));
    const offMsg = client.onMessage((msg) => {
      dispatch({ type: 'server', msg });
      switch (msg.type) {
        case 'response.audio.chunk':
          queue.enqueue(msg);
          break;
        case 'response.completed':
          queue.endTurn(msg.turnId);
          break;
        case 'response.cancelled':
          if (queue.currentTurnId === msg.turnId) void queue.clear();
          break;
      }
    });
    client.connect();
    return () => {
      offState();
      offMsg();
      client.disconnect();
    };
  }, [client, queue]);

  // Playback events drive the "speaking" state and captions.
  useEffect(() => {
    const off = queue.on((e) => {
      if (e.type === 'chunk.started') dispatch({ type: 'speaking', text: e.chunk.text });
      if (e.type === 'drained') dispatch({ type: 'playback.drained', turnId: e.turnId });
    });
    return () => {
      off();
      output.dispose();
    };
  }, [queue, output]);

  /** Stops the assistant mid-sentence (barge-in). */
  const interrupt = useCallback(async () => {
    if (activeTurn.current) client.send({ type: 'response.cancel' });
    await queue.clear();
    dispatch({ type: 'interrupt' });
  }, [client, queue]);

  const startListening = useCallback(async () => {
    await interrupt();
    void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium);
    try {
      await recorder.prepareToRecordAsync();
      recorder.record();
      recordingStartedAt.current = Date.now();
      dispatch({ type: 'listening.start' });
    } catch (err) {
      dispatch({ type: 'error', message: `Could not start recording: ${String(err)}` });
    }
  }, [interrupt, recorder]);

  const stopListening = useCallback(async () => {
    if (!recorder.isRecording) return;
    await recorder.stop();
    void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
    if (Date.now() - recordingStartedAt.current < MIN_RECORDING_MS || !recorder.uri) {
      dispatch({ type: 'listening.cancel' });
      return;
    }
    dispatch({ type: 'listening.stop' });
    try {
      const audio = await readRecordingBase64(recorder.uri);
      client.send({ type: 'audio.commit', audio, mimeType: RECORDING_MIME });
    } catch (err) {
      dispatch({ type: 'error', message: `Could not read the recording: ${String(err)}` });
    }
  }, [client, recorder]);

  const sendText = useCallback(
    async (text: string) => {
      const trimmed = text.trim();
      if (!trimmed) return;
      await interrupt();
      dispatch({ type: 'text.sent', text: trimmed, localId: `local-${Date.now()}` });
      client.send({ type: 'text.input', text: trimmed });
    },
    [client, interrupt],
  );

  const reset = useCallback(async () => {
    await interrupt();
    client.send({ type: 'session.reset' });
    dispatch({ type: 'clear' });
  }, [client, interrupt]);

  return {
    state,
    /** Microphone level in dBFS (-160..0) while recording. */
    metering: recorderState.isRecording ? (recorderState.metering ?? -160) : -160,
    recordingMs: recorderState.durationMillis,
    startListening,
    stopListening,
    sendText,
    interrupt,
    reset,
  };
}
