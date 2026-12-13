import { useEffect, useState } from 'react';
import {
  FAILURE_CAPTURE_KEY,
  FAILURE_SAMPLES_CHANGED,
  listFailureSamples,
  clearFailureSamples,
  exportFailureSamples,
  failureCaptureEnabled,
  type FailureSample,
} from './failureSamples';
import {
  localFailureSinkStatus,
  PROJECT_SAMPLE_KEY,
  type LocalFailureSinkStatus,
} from './localFailureSink';

export function BrowserFailureSamplesPanel({
  active,
  onEnabled,
  onCapture,
}: {
  active: boolean;
  onEnabled: (enabled: boolean) => void;
  onCapture: () => void;
}) {
  const [enabled, setEnabled] = useState(() => failureCaptureEnabled());
  const [sink, setSink] = useState<LocalFailureSinkStatus | null>(null);
  const [mirror, setMirror] = useState(() => localStorage.getItem(PROJECT_SAMPLE_KEY) !== 'false');
  const [samples, setSamples] = useState<FailureSample[]>([]);
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    let mounted = true;
    const refresh = () =>
      void Promise.all([listFailureSamples(), localFailureSinkStatus(true)])
        .then(([rows, local]) => {
          if (mounted) {
            setSamples(rows);
            setSink(local);
            setEnabled(failureCaptureEnabled());
            setSaving(false);
          }
        })
        .catch((e) => {
          if (mounted) setError(String(e));
        });
    const failed = (e: Event) => {
      setError((e as CustomEvent<string>).detail);
      setSaving(false);
    };
    refresh();
    const timer = window.setInterval(refresh, 60000);
    window.addEventListener(FAILURE_SAMPLES_CHANGED, refresh);
    window.addEventListener('maple-failure-capture-error', failed);
    return () => {
      mounted = false;
      clearInterval(timer);
      window.removeEventListener(FAILURE_SAMPLES_CHANGED, refresh);
      window.removeEventListener('maple-failure-capture-error', failed);
    };
  }, []);
  useEffect(() => {
    if (!saving) return;
    const t = window.setTimeout(() => setSaving(false), 5000);
    return () => clearTimeout(t);
  }, [saving]);
  const bytes = samples.reduce((n, s) => n + s.bytes, 0);
  async function download() {
    setBusy(true);
    setError('');
    try {
      const current = await listFailureSamples();
      const blob = await exportFailureSamples(current),
        url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = 'maple-detection-samples.json';
      a.click();
      window.setTimeout(() => URL.revokeObjectURL(url), 1000);
    } catch (e) {
      setError(String(e));
    } finally {
      setBusy(false);
    }
  }
  return (
    <section className="capture-debug" aria-label="Local recognition samples">
      <label className="toggle">
        <input
          type="checkbox"
          checked={enabled}
          onChange={(e) => {
            setEnabled(e.target.checked);
            localStorage.setItem(FAILURE_CAPTURE_KEY, String(e.target.checked));
            onEnabled(e.target.checked);
          }}
        />{' '}
        Keep failed detection samples on this device
      </label>
      <p className="hint">
        Optional: one sample after 5 seconds of unreadable map text. At most 5 samples / 20 MB, one
        per minute; expire after 7 days. Only your selected game window is saved. Nothing is sent to
        a cloud service.
      </p>
      {sink && (
        <>
          <label className="toggle">
            <input
              type="checkbox"
              checked={mirror}
              onChange={(e) => {
                setMirror(e.target.checked);
                localStorage.setItem(PROJECT_SAMPLE_KEY, String(e.target.checked));
                localStorage.setItem(FAILURE_CAPTURE_KEY, String(enabled));
              }}
            />{' '}
            Also save PNGs and metadata in this local project
          </label>
          <p className="hint">
            Project folder: <code>{sink.directory}</code> · {sink.count}/5 samples ·{' '}
            {(sink.bytes / 1048576).toFixed(1)} MB
          </p>
        </>
      )}
      <p className="hint" role="status">
        {samples.length}/5 samples · {(bytes / 1048576).toFixed(1)} MB
      </p>
      <div className="game-connection-row">
        <button
          className="secondary compact"
          type="button"
          disabled={!active || saving}
          onClick={() => {
            setSaving(true);
            setError('');
            onCapture();
          }}
        >
          {saving ? 'Saving next frame…' : 'Save diagnostic now'}
        </button>
        <button
          className="secondary compact"
          type="button"
          disabled={!samples.length || busy}
          onClick={() => void download()}
        >
          Download samples
        </button>
        <button
          className="secondary compact"
          type="button"
          disabled={(!samples.length && !sink?.count) || busy}
          onClick={() => {
            setBusy(true);
            void clearFailureSamples()
              .catch((e) => setError(String(e)))
              .finally(() => setBusy(false));
          }}
        >
          Delete samples
        </button>
      </div>
      {samples.length > 0 && (
        <p className="hint">
          Latest: {new Date(samples[0].capturedAt).toLocaleTimeString()} ·{' '}
          {samples[0].observation.rawMap || 'No readable map text'} ·{' '}
          {samples[0].observation.mapReason}
        </p>
      )}
      {error && (
        <p className="detection-error" role="status">
          Local diagnostics: {error}
        </p>
      )}
    </section>
  );
}
