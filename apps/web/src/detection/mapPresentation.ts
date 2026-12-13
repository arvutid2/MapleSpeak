import type { MapLocation } from '@maple-voice/shared';

export const MAP_DISPLAY_GRACE_MS = 15_000;
export type ConfirmedMapDisplay = { name: string; region: string; at: number };
export interface MapPresentation {
  name: string | null;
  region: string;
  active: boolean;
  confirmed: boolean;
  unavailable: boolean;
  state: 'current' | 'stale' | 'unavailable' | 'idle';
  title: string;
  label: string;
  detail: string | null;
}

export function mapRegion(location: MapLocation) {
  try {
    const value = JSON.parse(location.diagnostics?.nativeMapValue ?? '{}') as { region?: unknown };
    return typeof value.region === 'string' ? value.region.trim() : '';
  } catch { return ''; }
}

export function isConfirmedMap(location: MapLocation) {
  return Boolean(location.mapName && (location.mapState === 'current' || location.status === 'confirmed'));
}

/** One presentation projection for the page, PiP and native bridge. Voice uses
 * the original evidence state, so holding a title cannot confirm a new room. */
export function presentMap(location: MapLocation, last: ConfirmedMapDisplay | null, now: number): MapPresentation {
  const active = location.nativeConnection === 'connected' || location.nativeConnection === 'connecting' ||
    location.captureConnection === 'connected' || location.captureConnection === 'connecting' ||
    location.status === 'capturing' || location.status === 'analyzing';
  const current = isConfirmedMap(location);
  const held = !current && active && last && (location.capturePaused || now - last.at < MAP_DISPLAY_GRACE_MS) ? last : null;
  const name = current ? location.mapName!.trim() : held?.name ?? null;
  const region = current ? mapRegion(location) : held?.region ?? '';
  const unavailable = !name && active && (
    (location.mapState === 'unavailable' && !['capturing', 'analyzing'].includes(location.status)) ||
    ['unavailable', 'error'].includes(location.status)
  );
  return {
    name, region, active, confirmed: Boolean(name), unavailable,
    state: name ? 'current' : unavailable ? 'unavailable' : active ? 'stale' : 'idle',
    title: name ?? (unavailable ? 'Map temporarily unavailable' : 'Your next adventure starts here'),
    label: name ? 'Map detected' : unavailable ? 'Map unavailable' : active ? 'Looking for your map…' : 'Connect your game to begin',
    detail: unavailable ? 'Retrying in the background · automatic switching paused' : null,
  };
}
