export const PROJECT_SAMPLE_KEY = 'maple-project-failure-mirror';
export interface LocalFailureSinkStatus {
  available: true;
  directory: string;
  count: number;
  bytes: number;
}
let pending: Promise<LocalFailureSinkStatus | null> | null = null;
let current: LocalFailureSinkStatus | null = null;
function localDevelopment() {
  const lanHost = import.meta.env.VITE_MAPLE_LAN_IP;
  const lanDiagnostics = import.meta.env.VITE_MAPLE_LAN_DIAGNOSTICS === '1';
  return (
    import.meta.env.DEV &&
    typeof window !== 'undefined' &&
    window.location.protocol === 'http:' &&
    (window.location.hostname === '127.0.0.1' ||
      (lanDiagnostics && !!lanHost && window.location.hostname === lanHost))
  );
}
export function projectSampleMirroring() {
  return (
    localDevelopment() && current !== null && localStorage.getItem(PROJECT_SAMPLE_KEY) !== 'false'
  );
}
export function defaultLocalFailureCapture() {
  return projectSampleMirroring();
}
export function localFailureSinkStatus(refresh = false) {
  if (!localDevelopment()) return Promise.resolve(null);
  if (!pending || refresh)
    pending = fetch('/__dev/ocr-samples', {
      credentials: 'omit',
      cache: 'no-store',
      redirect: 'error',
      signal: AbortSignal.timeout(3000),
    })
      .then(async (r) => {
        if (!r.ok) return null;
        const value = await r.json();
        return value.available === true ? (value as LocalFailureSinkStatus) : null;
      })
      .catch(() => null)
      .then((value) => {
        current = value;
        return value;
      });
  return pending;
}
export async function writeProjectSample(body: () => Promise<Blob>) {
  await localFailureSinkStatus();
  if (!projectSampleMirroring()) return;
  const response = await fetch('/__dev/ocr-samples', {
    method: 'POST',
    credentials: 'omit',
    redirect: 'error',
    headers: { 'Content-Type': 'application/json' },
    body: await body(),
    signal: AbortSignal.timeout(5000),
  });
  if (!response.ok)
    throw Error(
      `Local project sample write failed: ${(await response.json()).error ?? response.status}`,
    );
}
export async function clearProjectSamples() {
  if (!(await localFailureSinkStatus())) return;
  const response = await fetch('/__dev/ocr-samples', {
    method: 'DELETE',
    credentials: 'omit',
    redirect: 'error',
    signal: AbortSignal.timeout(5000),
  });
  if (!response.ok) throw Error('Could not delete the local project diagnostic samples.');
}
