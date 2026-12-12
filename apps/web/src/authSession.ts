/**
 * Small, framework-independent wrapper around the Supabase auth lifecycle.
 *
 * Supabase emits INITIAL_SESSION asynchronously. Calling getSession explicitly
 * as well makes restoration deterministic in a browser refresh and gives the
 * application a useful error when the stored refresh token cannot be renewed.
 * The callback never performs API work; callers can react from their own state
 * effects, which avoids re-entrancy/deadlocks inside Supabase auth-js.
 */
export interface AuthSession {
  user: { id: string };
}

export interface AuthSessionClient {
  auth: {
    getSession(): Promise<{
      data: { session: AuthSession | null };
      error: { message: string } | null;
    }>;
    onAuthStateChange(
      callback: (event: string, session: AuthSession | null) => void,
    ): { data: { subscription: { unsubscribe: () => void } } };
  };
}

export interface AuthActionClient extends AuthSessionClient {
  auth: AuthSessionClient['auth'] & {
    signInWithOAuth(options: {
      provider: 'google';
      options: { redirectTo: string };
    }): Promise<{ error: { message: string } | null }>;
    signOut(): Promise<{ error: { message: string } | null }>;
  };
}

export async function signInWithGoogle(client: AuthActionClient, redirectTo: string) {
  const { error } = await client.auth.signInWithOAuth({
    provider: 'google',
    options: { redirectTo },
  });
  if (error) throw new Error(error.message);
}

export async function signOut(client: AuthActionClient) {
  const { error } = await client.auth.signOut();
  if (error) throw new Error(error.message);
}

export function watchAuthSession(
  client: AuthSessionClient,
  onSession: (session: AuthSession | null) => void,
  onError: (error: Error) => void,
) {
  let stopped = false;
  const notify = (session: AuthSession | null) => {
    if (!stopped) onSession(session);
  };
  const { data } = client.auth.onAuthStateChange((_event, session) => notify(session));

  const restore = async () => {
    const result = await client.auth.getSession();
    if (stopped) return;
    if (result.error) {
      onError(new Error(result.error.message));
      return;
    }
    notify(result.data.session);
  };

  return {
    restore,
    unsubscribe: () => {
      stopped = true;
      data.subscription.unsubscribe();
    },
  };
}
