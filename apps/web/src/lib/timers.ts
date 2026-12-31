/**
 * Server-synchronized live timer utilities.
 * Uses serverOffsetMs = serverNowMs - Date.now() captured when API data arrives,
 * so browser clock drift or tab inactivity never produces wrong elapsed time.
 */

export function computeServerOffsetMs(serverNowIso: string, localNowMs: number = Date.now()): number {
  const serverMs = new Date(serverNowIso).getTime();
  if (!Number.isFinite(serverMs)) return 0;
  return serverMs - localNowMs;
}

export function getSyncedNowMs(serverOffsetMs: number, localNowMs: number = Date.now()): number {
  return localNowMs + serverOffsetMs;
}

export function computeElapsedSeconds(
  startedAtIso: string | null | undefined,
  syncedNowMs: number,
  endedAtIso?: string | null,
): number {
  if (!startedAtIso) return 0;
  const startMs = new Date(startedAtIso).getTime();
  const endMs = endedAtIso ? new Date(endedAtIso).getTime() : syncedNowMs;
  if (!Number.isFinite(startMs) || !Number.isFinite(endMs)) return 0;
  return Math.max(0, Math.floor((endMs - startMs) / 1000));
}

export function computeRemainingSeconds(
  startedAtIso: string | null | undefined,
  limitMins: number,
  syncedNowMs: number,
): number {
  const elapsed = computeElapsedSeconds(startedAtIso, syncedNowMs);
  return Math.max(0, 0, Math.round(limitMins * 60) - elapsed);
}

export function formatDurationHms(totalSeconds: number): string {
  const safe = Math.max(0, Math.floor(totalSeconds));
  const h = Math.floor(safe / 3600);
  const m = Math.floor((safe % 3600) / 60);
  const s = safe % 60;
  return [h, m, s].map((v) => String(v).padStart(2, '0')).join(':');
}

export function formatIstTime(iso: string | null | undefined): string {
  if (!iso) return '—';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '—';
  return d.toLocaleTimeString('en-IN', {
    timeZone: 'Asia/Kolkata',
    hour: '2-digit',
    minute: '2-digit',
    hour12: true,
  });
}

export function formatIstDate(iso: string | null | undefined): string {
  if (!iso) return '—';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '—';
  return d.toLocaleDateString('en-IN', {
    timeZone: 'Asia/Kolkata',
    day: '2-digit',
    month: 'short',
    year: 'numeric',
  });
}
