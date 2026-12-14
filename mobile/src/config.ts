/**
 * Server settings. Set them in mobile/.env (see .env.example):
 *   EXPO_PUBLIC_VOXAI_URL=ws://192.168.1.20:8787/v1/stream
 *   EXPO_PUBLIC_VOXAI_TOKEN=optional-shared-secret
 *
 * On a physical phone use your computer's LAN IP, not localhost.
 */
export const DEFAULT_SERVER_URL = process.env.EXPO_PUBLIC_VOXAI_URL ?? 'ws://localhost:8787/v1/stream';
export const SERVER_TOKEN = process.env.EXPO_PUBLIC_VOXAI_TOKEN || undefined;

/** Recordings shorter than this are treated as accidental taps. */
export const MIN_RECORDING_MS = 350;
