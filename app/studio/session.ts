// Who is signed in. Read once and cached; signing in or out updates it.
import type { SignedIn } from "../../shared/api/auth.js";
import { ApiError, getJson } from "../lib/api.js";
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

/** After signing in or out: forget everything cached, so no one sees another person's data. */
export function resetSession(user: SignedIn | null): void {
  queryClient.clear();
  if (user) queryClient.setQueryData(keys.me, user);
}
