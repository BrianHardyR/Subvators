// Who is signed in. Read once and cached; signing in or out updates it.
import type { SignedIn } from "../../shared/api/auth.js";
import { can, type Scope } from "../../shared/scopes.js";
import { ApiError, getJson, postJson } from "../lib/api.js";
import { forgetAll } from "./editor/keep.js";
import { recentSearches } from "./components/home/search.js";
import { keys, queryClient, useApi } from "../lib/query.js";

/** The signed-in member, or null when nobody is. */
export async function currentUser(): Promise<SignedIn | null> {
  try {
    return await queryClient.fetchQuery({ queryKey: keys.me, queryFn: () => getJson<SignedIn>("/api/auth/me"), staleTime: 60_000 });
  } catch (err) {
    if (err instanceof ApiError && err.status === 401) return null;
    throw err;
  }
}

/** For pages: the signed-in member (always there on pages behind sign-in). */
export const useMe = () => useApi<SignedIn>(keys.me, "/api/auth/me", { staleTime: 60_000 });

/**
 * For pages: whether the signed-in member has a scope (any one of a list), to show only what they can use.
 * Reactive: an admin changing their scopes reaches open pages through live updates.
 */
export function useCan(): (scope: Scope | readonly Scope[]) => boolean {
  const me = useMe();
  return (scope) => can(me.data.value, scope);
}

/**
 * After signing in or out: forget everything cached, so no one sees another person's data. Who is signed
 * in is replaced in place rather than dropped, so what watches it all the time (the app bar's initials,
 * the tabs their scopes allow) follows at once instead of keeping the previous answer.
 */
export function resetSession(user: SignedIn | null): void {
  queryClient.removeQueries({ predicate: (q) => q.queryKey[0] !== keys.me[0] });
  if (user) queryClient.setQueryData(keys.me, user);
  else void queryClient.resetQueries({ queryKey: keys.me });
}

/**
 * Sign out of this device: end the session on the server, then forget what this device keeps for the
 * person (unsaved forms, recent searches, everything cached). If the server can't be reached the session
 * cookie is still valid, so nothing is cleared and the error says so; the caller shows it.
 */
export async function signOut(): Promise<void> {
  try {
    await postJson("/api/auth/logout");
  } catch (err) {
    // 401: already signed out on the server, which is what was wanted.
    if (!(err instanceof ApiError && err.status === 401)) {
      throw new Error(err instanceof ApiError && err.status === 0
        ? "You're offline, so this device is still signed in. Sign out again once there's a connection."
        : "Signing out didn't work, so this device is still signed in. Try again.");
    }
  }
  forgetAll();
  try { localStorage.removeItem("sv-recent-searches"); } catch { /* nothing kept */ }
  recentSearches.value = [];
  resetSession(null);
}
