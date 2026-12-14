/** Web build: the recorder returns a blob: URL, which is fetched and base64-encoded. */
export async function readRecordingBase64(uri: string): Promise<string> {
  const blob = await (await fetch(uri)).blob();
  const dataUrl = await new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result));
    reader.onerror = () => reject(reader.error ?? new Error('Could not read recording'));
    reader.readAsDataURL(blob);
  });
  URL.revokeObjectURL(uri);
  return dataUrl.slice(dataUrl.indexOf(',') + 1);
}

/** The browser recorder produces WebM/Opus rather than m4a. */
export const RECORDING_MIME = 'audio/webm';
