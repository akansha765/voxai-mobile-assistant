import { createAudioPlayer, type AudioPlayer } from 'expo-audio';
import { File, Paths } from 'expo-file-system';
import type { AudioChunk, AudioOutput } from '../lib/PlaybackQueue';

const EXT: Record<string, string> = { 'audio/mpeg': 'mp3', 'audio/wav': 'wav', 'audio/aac': 'aac', 'audio/ogg': 'ogg' };

/**
 * Plays base64 audio chunks with expo-audio. Each chunk is written to the cache
 * directory, played with a single reused player, then deleted.
 */
export class ExpoAudioOutput implements AudioOutput {
  private player: AudioPlayer | null = null;
  private finishCurrent?: () => void;

  async play(chunk: AudioChunk): Promise<void> {
    const file = new File(Paths.cache, `voxai-${chunk.turnId}-${chunk.seq}.${EXT[chunk.mimeType] ?? 'mp3'}`);
    await file.write(chunk.audio, { encoding: 'base64' });
    const player = this.ensurePlayer();

    try {
      await new Promise<void>((resolve) => {
        let done = false;
        const sub = player.addListener('playbackStatusUpdate', (status) => {
          if (status.didJustFinish) end();
        });
        const end = () => {
          if (done) return;
          done = true;
          sub.remove();
          this.finishCurrent = undefined;
          resolve();
        };
        this.finishCurrent = end;
        player.replace({ uri: file.uri });
        player.play();
      });
    } finally {
      try {
        file.delete();
      } catch {
        // The OS cleans the cache directory anyway.
      }
    }
  }

  async stop(): Promise<void> {
    this.player?.pause();
    this.finishCurrent?.();
  }

  dispose(): void {
    this.finishCurrent?.();
    this.player?.remove();
    this.player = null;
  }

  private ensurePlayer(): AudioPlayer {
    if (!this.player) this.player = createAudioPlayer(null, { updateInterval: 100 });
    return this.player;
  }
}
