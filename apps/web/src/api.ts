import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import type { PublicConfig } from '@maple-voice/shared';
export let supabase: SupabaseClient | null = null;
export async function initialize(): Promise<PublicConfig> {
  const healthResponse = await fetch('/api/health', { cache: 'no-store' });
  const health = healthResponse.ok ? await healthResponse.json() : null;
  if (health?.service !== 'maple-voice-api' || health.contractVersion !== 3)
    throw new Error('Maple Voice’s background service needs restarting. Run npm run dev, then refresh this page.');
  const response = await fetch('/api/config');
  if (!response.ok) throw new Error('Maple Voice could not reach its server. Please try again.');
  const config: PublicConfig = await response.json();
  supabase = config.authConfigured
    ? createClient(config.supabaseUrl, config.supabaseKey, {
        auth: {
          flowType: 'pkce',
          detectSessionInUrl: true,
          persistSession: true,
          autoRefreshToken: true,
        },
      })
    : null;
  return config;
}
export async function openOverlay(): Promise<void> {
  const response = await fetch('/api/overlay/open', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{}' });
  const result = await response.json();
  if (!response.ok) throw new Error(result.error ?? 'Could not open the overlay. Start Maple Voice with npm run dev.');
}
export async function api<T>(path: string, body?: unknown, options: { signal?: AbortSignal } = {}): Promise<T> {
  const { data } = await supabase!.auth.getSession();
  if (!data.session) throw new Error('Sign in to continue.');
  if (options.signal?.aborted) throw new DOMException('Superseded voice action', 'AbortError');
  const response = await fetch(`/api${path}`, {
    method: body === undefined ? 'GET' : 'POST',
    headers: {
      Authorization: `Bearer ${data.session.access_token}`,
      ...(body === undefined ? {} : { 'Content-Type': 'application/json' }),
    },
    body: body === undefined ? undefined : JSON.stringify(body),
    signal: options.signal,
  });
  const result = await response.json();
  if (!response.ok) throw Object.assign(new Error(result.error ?? 'Please try again.'), { status: response.status });
  return result;
}
