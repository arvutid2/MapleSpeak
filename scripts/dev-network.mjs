import os from 'node:os';

/** Return the preferred private IPv4 address for an opt-in LAN dev server. */
export function preferredLanIPv4() {
  const interfaces = os.networkInterfaces();
  const addresses = Object.values(interfaces)
    .flatMap((entries) => entries ?? [])
    .filter((entry) => (entry.family === 'IPv4' || entry.family === 4) && !entry.internal)
    .map((entry) => entry.address)
    .filter((address) => !address.startsWith('169.254.'));
  const privateAddress = addresses.find(
    (address) =>
      address.startsWith('192.168.') ||
      address.startsWith('10.') ||
      /^172\.(1[6-9]|2\d|3[0-1])\./.test(address),
  );
  return privateAddress ?? addresses[0] ?? null;
}
