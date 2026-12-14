import { File } from 'expo-file-system';

/** Reads a finished recording as base64 and deletes the temporary file (iOS/Android). */
export async function readRecordingBase64(uri: string): Promise<string> {
  const file = new File(uri);
  const base64 = await file.base64();
  try {
    file.delete();
  } catch {
    // Temporary recordings are cleaned by the OS anyway.
  }
  return base64;
}

/** iOS and Android record AAC in an MPEG-4 container. */
export const RECORDING_MIME = 'audio/m4a';
