// The one data layer: TanStack Vue Query. Reads are queries keyed by area, so live updates
// (app/lib/live.ts) can refresh exactly what changed; every change sent marks all reads out of date.
import { computed, toValue, type MaybeRefOrGetter } from "vue";
import { QueryClient, useMutation, useQuery, useQueryClient } from "@tanstack/vue-query";
import { getJson, postJson, worthRetrying } from "./api.js";

export const queryClient = new QueryClient({
  defaultOptions: {
    // Lists refresh through live updates and after changes, not on every focus, so nothing being typed is wiped.
    queries: { staleTime: 30_000, gcTime: 10 * 60_000, retry: worthRetrying, refetchOnWindowFocus: false, refetchOnReconnect: true },
    mutations: { retry: false },
  },
});

/** Query keys, one family per area of the change feed (see keysForArea in live.ts). */
export const keys = {
  me: ["me"] as const,
  home: ["home"] as const,
  forms: ["forms"] as const,
  links: (form: string) => ["links", form] as const,
  formEnumerators: (form: string) => ["form-enumerators", form] as const,
  roster: ["enumerators"] as const,
  team: ["team"] as const,
  privacy: ["privacy"] as const,
  website: ["website"] as const,
  backup: ["backup"] as const,
  /** Enquiries: ["enquiries", "list", filters], ["enquiries", "one", id], ["enquiries", "dashboard"]; the prefix refreshes them all. */
  enquiries: ["enquiries"] as const,
  /** Insights data: ["insights", form, version, "live" | "test"]; a shorter prefix refreshes every view. */
  insights: (form?: string, ...scope: string[]) => (form === undefined ? ["insights"] : ["insights", form, ...scope]) as readonly string[],
};

/** A read: GET path, cached under key. Both may be refs or getters, e.g. when they depend on the route. */
export function useApi<T>(key: MaybeRefOrGetter<readonly unknown[]>, path: MaybeRefOrGetter<string>, options: { enabled?: MaybeRefOrGetter<boolean>; staleTime?: number } = {}) {
  return useQuery(computed(() => ({
    queryKey: toValue(key),
    queryFn: () => getJson<T>(toValue(path)),
    enabled: options.enabled === undefined ? true : toValue(options.enabled),
    ...(options.staleTime === undefined ? {} : { staleTime: options.staleTime }),
  })));
}

/** A change: POST body to path; afterwards every read on screen fetches again. */
export function useSend<T, B = unknown>(path: string | ((body: B) => string), opts: { invalidate?: boolean } = {}) {
  const client = useQueryClient();
  return useMutation<T, Error, B>({
    mutationFn: (body: B) => postJson<T>(typeof path === "function" ? path(body) : path, body),
    onSuccess: async () => { if (opts.invalidate !== false) await client.invalidateQueries(); },
  });
}
