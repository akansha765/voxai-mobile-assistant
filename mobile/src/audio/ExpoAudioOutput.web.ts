import type { AudioChunk, AudioOutput } from '../lib/PlaybackQueue';

/**
 * Web build: expo-file-system is not available in the browser, so chunks are
 * played straight from a data URL with an HTMLAudioElement.
 */
export class ExpoAudioOutput implements AudioOutput {
  private audio: HTMLAudioElement | null = null;
  private finishCurrent?: () => void;

  play(chunk: AudioChunk): Promise<void> {
    const audio = (this.audio ??= new Audio());
    return new Promise<void>((resolve, reject) => {
      let done = false;
      const end = () => {
        if (done) return;
        done = true;
        audio.onended = null;
        audio.onerror = null;
        this.finishCurrent = undefined;
        resolve();
      };
      this.finishCurrent = end;
      audio.onended = end;
      audio.onerror = () => {
        done = true;
        this.finishCurrent = undefined;
        reject(new Error('Browser could not decode the audio chunk'));
      };
      audio.src = `data:${chunk.mimeType};base64,${chunk.audio}`;
      // Autoplay can be blocked until the user interacts with the page; treat that as "played".
      audio.play().catch(end);
    });
  }

  async stop(): Promise<void> {
    this.audio?.pause();
    this.finishCurrent?.();
  }

  dispose(): void {
    this.finishCurrent?.();
    this.audio?.pause();
    this.audio = null;
  }
}
