export const MAPLE_WORLDS = ['Windia', 'Zenith'] as const;
export const MAPLE_CHANNELS = Array.from({ length: 40 }, (_, index) => String(index + 1));

export function selectedMapWorld(value: string): string {
  return MAPLE_WORLDS.find((world) => world.toLowerCase() === value.trim().toLowerCase()) ?? '';
}

export function selectedMapChannel(value: string): string {
  const channel = normalizeMapChannel(value);
  return MAPLE_CHANNELS.includes(channel) ? channel : '';
}

/**
 * Canonical channel key used by map voice rooms.
 *
 * MapleStory displays the same channel as either `5`, `CH 5`, or
 * `Channel 5` depending on where the user copied it from. Those values must
 * resolve to one room, while an empty value intentionally means all channels.
 */
export function normalizeMapChannel(value: string): string {
  const normalized = value
    .trim()
    .replace(/^channel\s*/i, '')
    .replace(/^ch\s*/i, '')
    .replace(/^#\s*/, '')
    .replace(/\s+/g, '')
    .toLowerCase();
  return normalized || 'any';
}

export function displayMapChannel(value: string): string {
  const normalized = normalizeMapChannel(value);
  return normalized === 'any' ? '' : `CH ${normalized}`;
}
