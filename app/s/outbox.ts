// The phone's data: the form is a TanStack query and each finished interview a TanStack mutation, all in
// one cache. After every change the cache is written to this phone's IndexedDB, and an interview only
// counts as saved once that write has finished. When the form opens again (after a restart, with or without
// signal) the saved cache comes back, and interviews still waiting carry on sending once there is signal.
//
// The database, store and key ("sv-forms" › "cache" › "state") and the mutation key ["submit"] are the
// ones the old phone app used, so interviews already waiting on enumerators' phones are picked up as they are.
import { ref } from "vue";
import { QueryClient, dehydrate, hydrate, onlineManager, type DehydratedState, type Mutation } from "@tanstack/vue-query";
import { ApiError, request } from "@/lib/api.js";
import type { Submitted } from "@shared/api/public.js";
import type { Outgoing } from "@shared/phone.js";
import { keys, remember, tokenFor } from "./device.js";

/** What became of a sent interview: accepted, or refused by the server (kept for the supervisor). */
type Result = { sent: true } | { refused: string };
type Sending = Mutation<Result, Error, Outgoing>;

export const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: Infinity, networkMode: "always" } } });

/** Bumped whenever something about the waiting interviews changes, so screens re-read them. */
export const changed = ref(0);
export const online = ref(onlineManager.isOnline());
/** Whether this phone can keep the interviews: "ok", "blocked" (an older tab of the form holds the storage),
 *  or "none" (the browser won't store anything, e.g. some private modes). Interviews still send either way. */
export const storage = ref<"ok" | "blocked" | "none">("ok");

// Signal problems, overloaded or busy servers: keep trying. A refusal (withdrawn code, sign in again): stop and say so.
const worthAnotherTry = (err: unknown): boolean => !(err instanceof ApiError) || err.status === 0 || err.status === 429 || err.status >= 500;

// Sends one saved interview (each has its own id, so sending it twice is harmless).
async function sendOne(item: Outgoing): Promise<Result> {
  const token = tokenFor(item.form);
  // A respondent's answers go without the code, even from a phone an enumerator later signed in on.
  const auth: Record<string, string> = !item.test && item.payload.by !== "respondent" && token ? { authorization: `Bearer ${token.token}` } : {};
  try {
    const r = await request<Submitted>("/api/public/submit", { form: item.form, test: item.test, responses: [item.payload] }, auth);
    const no = r.rejected.find((x) => x.uid === item.uid);
    return no ? { refused: no.reason || "refused" } : { sent: true };
  } catch (err) {
    if (err instanceof ApiError && err.status === 401 && !item.test) remember(keys.token(item.form), undefined); // ask for the code again
    throw err;
  }
}

queryClient.setMutationDefaults(["submit"], {
  mutationFn: (item: Outgoing) => sendOne(item),
  networkMode: "online", // waits, paused, while there is no signal
  retry: (_count, err) => worthAnotherTry(err),
  retryDelay: (n) => Math.min(60_000, 2000 * 2 ** n),
  scope: { id: "submit" }, // one at a time, oldest first
  gcTime: Infinity,
});

// ----- the copy on this phone (IndexedDB) -----
let opening: Promise<IDBDatabase> | null = null;
function database(): Promise<IDBDatabase> {
  opening ??= new Promise((resolve, reject) => {
    const r = indexedDB.open("sv-forms", 2);
    r.onupgradeneeded = () => {
      const d = r.result;
      // "queue" and "refused" held interviews before TanStack; kept only to move them across.
      for (const name of ["queue", "refused"]) if (!d.objectStoreNames.contains(name)) d.createObjectStore(name, { keyPath: "uid" });
      if (!d.objectStoreNames.contains("cache")) d.createObjectStore("cache");
    };
    // Another tab still has the older version of the storage open: work from memory rather than wait.
    r.onblocked = () => { storage.value = "blocked"; reject(new Error("blocked")); };
    r.onsuccess = () => {
      // Let a newer version of the form, opened in another tab, take over the storage.
      r.result.onversionchange = () => { r.result.close(); opening = null; };
      resolve(r.result);
    };
    r.onerror = () => reject(r.error);
  });
  return opening;
}
async function inStore<T>(name: string, mode: IDBTransactionMode, work: (s: IDBObjectStore) => IDBRequest<T> | void): Promise<T | undefined> {
  const db = await database();
  return new Promise((resolve, reject) => {
    const t = db.transaction(name, mode);
    const req = work(t.objectStore(name));
    t.oncomplete = () => resolve(req ? req.result : undefined);
    t.onerror = () => reject(t.error);
    t.onabort = () => reject(t.error);
  });
}

// Every mutation in this cache is a ["submit"] one apart from sign-ins and the like; only those are kept.
const isSubmit = (m: { options: { mutationKey?: readonly unknown[] } }): boolean => m.options.mutationKey?.[0] === "submit";
const refusalOf = (m: Sending): string | null => (m.state.status === "success" && m.state.data && "refused" in m.state.data ? m.state.data.refused : null);
const submits = (): Sending[] => queryClient.getMutationCache().getAll().filter(isSubmit) as unknown as Sending[];

// Kept on the phone: interviews not yet accepted, ones the server refused (for the supervisor), and forms.
function snapshot(): DehydratedState {
  const saved = dehydrate(queryClient, {
    shouldDehydrateMutation: (m) => isSubmit(m) && (m.state.status !== "success" || refusalOf(m as unknown as Sending) !== null),
    shouldDehydrateQuery: (q) => q.queryKey[0] === "form" && !q.queryKey[2] && q.state.data !== undefined,
  });
  return JSON.parse(JSON.stringify(saved)) as DehydratedState; // plain data only
}
let writing: Promise<unknown> = Promise.resolve();
// Nothing is written until the saved copy has been read back: writing first would replace interviews
// still waiting on this phone with an empty list.
let restored = false;
/** Writes the cache to the phone; resolves once it is stored (at once, without writing, when it can't be). */
export function persist(): Promise<void> {
  if (!restored) return Promise.resolve();
  const w = writing.then(() => inStore("cache", "readwrite", (s) => { s.put(snapshot(), "state"); })).then(() => undefined);
  writing = w.catch(() => undefined);
  return w;
}

/** Brings back the saved cache. Interviews that hadn't been accepted wait to be sent again. */
export async function restore(): Promise<void> {
  try {
    const saved = await inStore<DehydratedState | undefined>("cache", "readonly", (s) => s.get("state"));
    if (saved) {
      for (const m of saved.mutations) {
        if (m.state.status !== "success") Object.assign(m.state, { status: "pending", isPaused: true, error: null, failureReason: null });
      }
      hydrate(queryClient, saved);
    }
    restored = true;
    storage.value = "ok";
    await moveOldQueue();
    await persist(); // anything saved while the copy was being read
  } catch {
    // No storage on this phone (or another tab holds it): work from memory, and never overwrite the copy.
    if (!restored && storage.value === "ok") storage.value = "none";
  }
}

const have = (id: string): boolean => submits().some((m) => m.state.variables?.uid === id);
type OldItem = Outgoing & { reason?: string };
// Interviews saved by the version of the app before TanStack: move them into the cache, then clear the old stores.
async function moveOldQueue(): Promise<void> {
  const [waitingOld = [], refusedOld = []] = await Promise.all([
    inStore<OldItem[]>("queue", "readonly", (s) => s.getAll() as IDBRequest<OldItem[]>),
    inStore<OldItem[]>("refused", "readonly", (s) => s.getAll() as IDBRequest<OldItem[]>),
  ]);
  if (!waitingOld.length && !refusedOld.length) return;
  for (const item of waitingOld) if (!have(item.uid)) start(item);
  const gone = refusedOld.filter((i) => !have(i.uid)).map((i) => ({
    mutationKey: ["submit"], scope: { id: "submit" },
    state: {
      context: undefined, data: { refused: i.reason || "refused" }, error: null, failureCount: 0, failureReason: null, isPaused: false,
      status: "success" as const, variables: { uid: i.uid, form: i.form, test: i.test, payload: i.payload, savedAt: i.savedAt }, submittedAt: Date.parse(i.savedAt) || Date.now(),
    },
  }));
  if (gone.length) hydrate(queryClient, { mutations: gone, queries: [] } as unknown as DehydratedState);
  await persist();
  await inStore("queue", "readwrite", (s) => { s.clear(); });
  await inStore("refused", "readwrite", (s) => { s.clear(); });
}

// ----- interviews waiting to send -----
function start(item: Outgoing): Sending {
  const m = queryClient.getMutationCache().build<Result, Error, Outgoing, unknown>(queryClient, { mutationKey: ["submit"] });
  m.execute(item).catch(() => undefined);
  return m;
}
/** Saves a finished interview: resolves once it is stored on this phone (and it starts sending if it can).
 *  When the phone can't store it, it is still sent from memory and `storage` says so. */
export async function enqueue(item: Outgoing): Promise<void> {
  start(item);
  if (!restored) return;
  try {
    await persist();
  } catch {
    storage.value = "none";
  }
}
/** "Send now", coming back online, signing in again: retry the ones that stopped for a fixable reason too. */
export function sendAll(): void {
  const cache = queryClient.getMutationCache();
  for (const m of submits().filter((x) => x.state.status === "error")) {
    const v = m.state.variables;
    cache.remove(m);
    if (v) start(v);
  }
  queryClient.resumePausedMutations().catch(() => undefined);
}

export type Waiting = { uid: string; status: Sending["state"]["status"]; paused: boolean; failures: number; error: unknown; refused: string | null };
const view = (m: Sending): Waiting => ({
  uid: m.state.variables?.uid ?? "", status: m.state.status, paused: m.state.isPaused, failures: m.state.failureCount, error: m.state.error, refused: refusalOf(m),
});
/** This form's saved interviews (test ones apart), including ones the server refused. */
export function interviewsFor(form: string, test: boolean): Waiting[] {
  void changed.value; // re-read when the cache changes
  return submits().filter((m) => m.state.variables?.form === form && Boolean(m.state.variables.test) === test).map(view);
}
/** One saved interview by its id; null once it was accepted (accepted ones aren't kept). */
export function interview(id: string): Waiting | null {
  void changed.value;
  const m = submits().find((x) => x.state.variables?.uid === id);
  return m ? view(m) : null;
}

queryClient.getMutationCache().subscribe((ev) => {
  if (!ev.mutation || !isSubmit(ev.mutation)) return;
  const m = ev.mutation as unknown as Sending;
  if (ev.type === "updated" && m.state.status === "success" && refusalOf(m) === null) queryClient.getMutationCache().remove(m); // accepted: nothing left to keep
  if (ev.type === "updated" || ev.type === "removed") persist().catch(() => undefined);
  changed.value++;
});
queryClient.getQueryCache().subscribe((ev) => { if (ev.type === "updated" && ev.query.queryKey[0] === "form") persist().catch(() => undefined); });
onlineManager.subscribe((on) => { online.value = on; changed.value++; if (on) sendAll(); });
setInterval(() => { if (onlineManager.isOnline()) sendAll(); }, 60_000);
