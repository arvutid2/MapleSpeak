import { describe, expect, it, vi } from 'vitest';
import {
  authRedirectUrl,
  readAuthCallbackError,
  signInWithGoogle,
  signOut,
  watchAuthSession,
  type AuthActionClient,
  type AuthSession,
  type AuthSessionClient,
} from '../apps/web/src/authSession.js';

function client(initial: AuthSession | null, error: { message: string } | null = null) {
  let callback: ((event: string, session: AuthSession | null) => void) | undefined;
  const unsubscribe = vi.fn();
  const auth: AuthSessionClient['auth'] = {
    getSession: vi.fn(async () => ({ data: { session: initial }, error })),
    onAuthStateChange: vi.fn((next) => {
      callback = next;
      return { data: { subscription: { unsubscribe } } };
    }),
  };
  return {
    client: { auth } satisfies AuthSessionClient,
    emit: (session: AuthSession | null) => callback?.('SIGNED_IN', session),
    unsubscribe,
  };
}

describe('Supabase auth session lifecycle', () => {
  it('builds OAuth redirects from the active browser origin, including a LAN origin', () => {
    expect(authRedirectUrl({ origin: 'http://192.168.1.242:5173', pathname: '/' })).toBe(
      'http://192.168.1.242:5173/',
    );
    expect(authRedirectUrl({ origin: 'http://127.0.0.1:5173', pathname: '/map' })).toBe(
      'http://127.0.0.1:5173/map',
    );
  });

  it('turns OAuth callback failures into an actionable message', () => {
    expect(
      readAuthCallbackError({ search: '?error=redirect_uri_not_allowed&error_code=bad_redirect', hash: '' }),
    ).toBe('Google sign-in failed: bad redirect');
    expect(readAuthCallbackError({ search: '', hash: '#error=access_denied&error_description=User%20cancelled' })).toBe(
      'Google sign-in failed: User cancelled',
    );
    expect(readAuthCallbackError({ search: '', hash: '' })).toBeNull();
  });

  it('starts Google OAuth with the local callback and propagates logout errors', async () => {
    const fixture = client(null);
    const signInWithOAuth = vi.fn(async () => ({ error: null }));
    const signOutCall = vi.fn(async () => ({ error: null }));
    const actionClient = {
      ...fixture.client,
      auth: { ...fixture.client.auth, signInWithOAuth, signOut: signOutCall },
    } satisfies AuthActionClient;

    await signInWithGoogle(actionClient, 'http://127.0.0.1:5173/');
    await signOut(actionClient);
    expect(signInWithOAuth).toHaveBeenCalledWith({
      provider: 'google',
      options: { redirectTo: 'http://127.0.0.1:5173/' },
    });
    expect(signOutCall).toHaveBeenCalledOnce();

    const failed = {
      ...actionClient,
      auth: {
        ...actionClient.auth,
        signOut: vi.fn(async () => ({ error: { message: 'logout failed' } })),
      },
    } satisfies AuthActionClient;
    await expect(signOut(failed)).rejects.toThrow('logout failed');
  });

  it('restores a stored session and observes logout', async () => {
    const stored = { user: { id: 'alice' } };
    const fixture = client(stored);
    const sessions: (AuthSession | null)[] = [];
    const watcher = watchAuthSession(fixture.client, (session) => sessions.push(session), () => {});

    await watcher.restore();
    fixture.emit(null);
    expect(sessions).toEqual([stored, null]);

    watcher.unsubscribe();
    fixture.emit(stored);
    expect(sessions).toEqual([stored, null]);
    expect(fixture.unsubscribe).toHaveBeenCalledOnce();
  });

  it('surfaces refresh/session restoration errors instead of claiming signed in', async () => {
    const fixture = client(null, { message: 'refresh token expired' });
    const onError = vi.fn();
    const watcher = watchAuthSession(fixture.client, vi.fn(), onError);

    await watcher.restore();
    expect(onError).toHaveBeenCalledWith(expect.objectContaining({ message: 'refresh token expired' }));
    watcher.unsubscribe();
  });
});
