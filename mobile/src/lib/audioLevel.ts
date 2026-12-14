/**
 * Maps recorder metering (dBFS, about -160 … 0) to a 0…1 level for the UI.
 * Speech usually sits between -50 and -10 dBFS, so that range is stretched.
 */
export function meteringToLevel(db: number, floor = -50, ceil = -10): number {
  if (!Number.isFinite(db)) return 0;
  const clamped = Math.min(ceil, Math.max(floor, db));
  return (clamped - floor) / (ceil - floor);
}

export function formatMs(ms: number): string {
  return ms < 1000 ? `${Math.round(ms)} ms` : `${(ms / 1000).toFixed(1)} s`;
}
