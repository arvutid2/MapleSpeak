import { useEffect, useRef, useState } from 'react';
import type { MapLocation } from '@maple-voice/shared';
import { isConfirmedMap, mapRegion, presentMap, MAP_DISPLAY_GRACE_MS, type ConfirmedMapDisplay } from './mapPresentation';

export function useMapPresentation(location: MapLocation) {
  const last = useRef<ConfirmedMapDisplay | null>(null);
  const [, refresh] = useState(0);
  const confirmed = isConfirmedMap(location);
  // Every fresh observation refreshes the display grace, even when the name
  // hasn't changed for hours. Both views consume this single retained value.
  if (confirmed) last.current = { name: location.mapName!, region: mapRegion(location), at: location.observedAt ?? Date.now() };
  if (location.status === 'idle' || location.status === 'stopped') last.current = null;
  const expiresAt = !confirmed && !location.capturePaused && last.current ? last.current.at + MAP_DISPLAY_GRACE_MS : null;
  useEffect(() => {
    if (expiresAt === null) return;
    const delay = expiresAt - Date.now();
    if (delay <= 0) return;
    const timer = window.setTimeout(() => refresh((n) => n + 1), delay + 1);
    return () => window.clearTimeout(timer);
  }, [expiresAt]);
  return presentMap(location, last.current, Date.now());
}
