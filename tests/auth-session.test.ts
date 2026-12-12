import { describe, expect, it, vi } from 'vitest';
import {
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
