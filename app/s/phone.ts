// The phone form's state: which form, which screen, the interview in progress. One reactive object the
// screens read and change through the functions here.
import { reactive } from "vue";
import { ApiError, request, getJson } from "@/lib/api.js";
import type { EnumeratorLink, EnumeratorSignedIn, LinkOpened, PublicForm, PublicFormReply } from "@shared/api/public.js";
import type { PrivacySettings } from "@shared/api/team.js";
import type { Text } from "@shared/form.js";
import { answersToSend, consented, outgoing, visibleQuestions, type Interview } from "@shared/phone.js";
import { keys, recall, remember, tokenFor, uid, type Token } from "./device.js";
import { enqueue, persist, queryClient, restore, sendAll } from "./outbox.js";
import { MutationObserver } from "@tanstack/vue-query";
import type { AnswerValue } from "@shared/form.js";

/** A one-off request to the server, through TanStack like everything else (tried once, even offline). */
const once = <T>(fn: () => Promise<T>): Promise<T> => new MutationObserver<T, Error, void>(queryClient, { mutationFn: fn, networkMode: "always" }).mutate();

export type Screen = "loading" | "missing" | "cant-open" | "closed" | "home" | "sign-in" | "question" | "done";
/** What the phone remembers when the form has closed. The server's 410 reply names nothing, so the title
 *  and mode come from the copy of the form this phone saved earlier, if it has one. */
type Closed = { closed: true; title: string; mode: string | null };
type Saved = PublicFormReply | Closed;

const path = location.pathname.split("/")[2] ?? "";
const params = new URLSearchParams(location.search);

export const phone = reactive({
  formId: decodeURIComponent(path).trim(),
  preview: Number(params.get("preview")) || 0,
  screen: "loading" as Screen,
  form: null as PublicForm | null,
  privacy: null as PrivacySettings | null,
  closesAt: null as string | null,
  closed: null as Closed | null,
  lang: "en",
  interview: null as Interview | null,
  /** The form was updated mid-interview, so the unfinished one was saved as incomplete. */
  keptOld: false,
  /** The interview just finished, for the note on the "sent" screen. */
  lastUid: null as string | null,
  /** Who gave the answers in the interview just finished. */
  lastBy: null as Interview["by"] | null,
  /** Why the form can't open, or a problem to show on the start screen. */
  message: "",
});

// A tracked link (?l=code) is remembered on the phone, so answers saved offline still count for it.
const LINK = /^[a-z0-9]{4,12}$/;
if (LINK.test(params.get("l") ?? "")) remember(keys.link(phone.formId), params.get("l"));

export const token = (): Token | null => tokenFor(phone.formId);
export const signedIn = (): boolean => token() !== null;
/** Interviews on this phone are an enumerator's: always on interviewer-led forms, and on forms for both
 *  once the phone is signed in with a code. Otherwise a respondent is filling it in. */
export const byEnumerator = (): boolean => phone.form?.mode === "interviewer" || (phone.form?.mode === "both" && signedIn());

/** Text in the chosen language, else the form's first. */
export function tr(t: Text | string | null | undefined): string {
  if (!t) return "";
  if (typeof t === "string") return t;
  return t[phone.lang] ?? (phone.form ? t[phone.form.languages[0] ?? ""] : "") ?? "";
}
export const mainTitle = (): string => (phone.form ? phone.form.title[phone.form.languages[0] ?? ""] ?? "" : phone.closed?.title ?? "");

const draftKey = (): string => keys.draft(phone.formId, phone.preview);
export const saveDraft = (): void => remember(draftKey(), phone.interview);
export const isClosedNow = (): boolean => !phone.preview && !!phone.closesAt && Date.parse(phone.closesAt) <= Date.now();

// A form saved for offline use by the old app's service worker (it kept a copy).
async function olderCopy(url: string): Promise<PublicFormReply | null> {
  if (!("caches" in window)) return null;
  try {
    const r = await caches.match(url);
    return r && r.ok ? ((await r.json()) as PublicFormReply) : null;
  } catch {
    return null;
  }
}

/** Opens the form: from the server when there is signal, else the copy on this phone. */
export async function boot(): Promise<void> {
  if (!phone.formId) { phone.screen = "missing"; return; }
  const url = `/api/public/form?id=${encodeURIComponent(phone.formId)}${phone.preview ? `&preview=${phone.preview}` : ""}`;
  const key = ["form", phone.formId, phone.preview || 0];
  let saved: Saved | undefined;
  try {
    await restore();
    saved = queryClient.getQueryData<Saved>(key);
    const d = await queryClient.fetchQuery<Saved>({ queryKey: key, queryFn: async () => {
      const r = await getJson<PublicFormReply>(url);
      // Only a reply with a form is kept on this phone; anything else is treated like no signal.
      if (!r || typeof r !== "object" || !r.form || !Array.isArray(r.form.questions)) throw new ApiError("No connection. Check the signal and try again.", 0, {});
      return r;
    }, staleTime: 0 }).catch(async (err: unknown) => {
      // The form is gone or closed: say so. Any other trouble (a server error, no signal) uses the copy on this phone.
      if (err instanceof ApiError && (err.status === 404 || err.status === 410)) throw err;
      if (saved) return saved; // no signal: the copy on this phone
      const old = await olderCopy(url);
      if (!old && err instanceof ApiError && err.status) throw err;
      if (!old) throw new Error("This form hasn't been opened on this phone with signal yet. Open it once with signal, then it works offline.");
      queryClient.setQueryData(key, old);
      return old;
    });
    if ("closed" in d) { showClosed(d); return; } // remembered from the last time there was signal
    open(d);
  } catch (err) {
    if (err instanceof ApiError && err.status === 410) {
      const known = saved && !("closed" in saved) ? saved.form : null;
      const info: Closed = { closed: true, title: known ? known.title[known.languages[0] ?? ""] ?? "" : "", mode: known?.mode ?? null };
      queryClient.setQueryData(key, info);
      persist().catch(() => undefined);
      showClosed(info);
      return;
    }
    phone.message = err instanceof ApiError && err.status === 404 ? "This form isn't available. Check the link you were given." : err instanceof Error ? err.message : String(err);
    phone.screen = "cant-open";
    sendAll();
  }
}

const given = (a: Interview["answers"]): Record<string, AnswerValue> =>
  Object.fromEntries(Object.entries(a).filter((e): e is [string, AnswerValue] => e[1] !== undefined));

function open(d: PublicFormReply): void {
  phone.form = d.form;
  phone.closesAt = d.closesAt;
  phone.privacy = d.privacy;
  document.title = `${mainTitle()} - Subvators`;
  const lang = recall<string>(keys.lang(phone.formId));
  phone.lang = lang && d.form.languages.includes(lang) ? lang : d.form.languages[0] ?? "en";
  const st = recall<Interview>(draftKey());
  if (st && st.version !== d.form.version) {
    // The form was updated mid-interview: send what was answered against the version it was started on.
    remember(draftKey(), undefined);
    if (Object.keys(st.answers).length) { phone.keptOld = true; enqueue(outgoing(placed(st, d.form), phone.formId, Boolean(phone.preview), false, given(st.answers))).catch(() => undefined); }
    phone.interview = null;
  } else phone.interview = st;
  goHome();
  sendAll();
  countOpen();
}

function showClosed(info: Closed | null): void {
  phone.closed = info ?? (phone.form ? { closed: true, title: mainTitle(), mode: phone.form.mode } : null);
  document.title = phone.closed?.title ? `${phone.closed.title} - Subvators` : "Survey closed - Subvators";
  phone.screen = "closed";
  sendAll();
}

// Counts this phone's first open of the link it came from (once per link), for the team's link figures.
// Nothing identifying is sent: the phone remembers it has been counted.
function countOpen(): void {
  if (phone.preview || !phone.form || phone.form.mode === "interviewer" || signedIn() || !navigator.onLine) return;
  const link = recall<string>(keys.link(phone.formId)) ?? "";
  const k = keys.opened(phone.formId, link);
  if (recall(k)) return;
  once(() => request<LinkOpened>("/api/public/open", { form: phone.formId, link: link || null })).then(() => remember(k, 1), () => undefined);
}

/** The start screen (or the sign-in, closed screens when those apply). */
export function goHome(): void {
  if (isClosedNow() && !phone.interview) { showClosed(null); return; }
  if (phone.form?.mode === "interviewer" && !phone.preview && !signedIn()) { phone.screen = "sign-in"; return; }
  phone.message = "";
  phone.screen = "home";
}

export function setLang(l: string): void {
  phone.lang = l;
  remember(keys.lang(phone.formId), l);
  if (phone.interview) { phone.interview.lang = l; saveDraft(); }
}

/** Starts a new interview, or continues the one in progress. */
export function begin(): void {
  if (!phone.form) return;
  if (!phone.interview && isClosedNow()) { showClosed(null); return; }
  if (!phone.interview) {
    const st: Interview = { uid: uid(), version: phone.form.version, lang: phone.lang, started: new Date().toISOString(), answers: {}, at: 0, by: byEnumerator() ? "enumerator" : "respondent" };
    if (st.by === "respondent") st.link = recall<string>(keys.link(phone.formId));
    phone.interview = st;
    // A form without a consent question asks for the location straight away; one with it, only after "Yes".
    if (!phone.form.questions.some((q) => q.type === "consent")) locate();
    saveDraft();
  }
  phone.screen = "question";
}

// Where the answers are given: the phone's location if the person allows it (rounded to about 100 m on the
// server). Without it, the server notes the town from the phone's network instead. Asked only once the
// person has agreed to take part, so nobody who says no is ever asked for their location.
function locate(): void {
  const st = phone.interview;
  if (!st || st.lat !== undefined) return;
  navigator.geolocation?.getCurrentPosition((p) => {
    if (phone.interview?.uid !== st.uid) return;
    phone.interview.lat = p.coords.latitude;
    phone.interview.lng = p.coords.longitude;
    saveDraft();
  }, () => undefined, { enableHighAccuracy: false, timeout: 10_000, maximumAge: 300_000 });
}

/** After the consent question: "Yes" asks for the location; anything else forgets any location kept. */
export function consentAnswered(): void {
  const st = phone.interview;
  if (!st || !phone.form) return;
  if (consented(phone.form.questions, st.answers)) { locate(); return; }
  delete st.lat;
  delete st.lng;
  saveDraft();
}

/** The interview as sent: a refusal never carries a location. */
function placed(st: Interview, form: PublicForm): Interview {
  if (consented(form.questions, st.answers)) return st;
  const { lat: _lat, lng: _lng, ...rest } = st;
  return rest;
}

export function discardAndBegin(): void {
  phone.interview = null;
  remember(draftKey(), undefined);
  begin();
}

/** Saves the interview on the phone (complete, or stopped early) and shows the "saved" screen. */
export async function finish(complete: boolean): Promise<void> {
  const st = phone.interview;
  if (!st || !phone.form) return;
  const item = outgoing(placed(st, phone.form), phone.formId, Boolean(phone.preview), complete, answersToSend(phone.form.questions, st.answers));
  await enqueue(item); // sent from memory when the phone can't keep it (the frame says so)
  phone.lastUid = item.uid;
  phone.lastBy = st.by;
  phone.interview = null;
  remember(draftKey(), undefined);
  phone.screen = "done";
}

export const shownQuestions = () => (phone.form && phone.interview ? visibleQuestions(phone.form.questions, phone.interview.answers) : []);

/** Signs this phone in with an enumerator's code. */
export async function signInWith(code: string): Promise<void> {
  const d = await once(() => request<EnumeratorSignedIn>("/api/public/enumerator", { form: phone.formId, code }));
  remember(keys.token(phone.formId), { token: d.token, name: d.name });
  goHome();
  sendAll();
}

export function signOut(): void {
  remember(keys.token(phone.formId), undefined);
  remember(keys.myLink(phone.formId), undefined);
  goHome();
}

/** The enumerator's own link code, fetched once with signal and kept so the QR works offline afterwards. */
export async function myLinkCode(): Promise<string> {
  const saved = recall<string>(keys.myLink(phone.formId));
  if (saved) return saved;
  if (!navigator.onLine) throw new Error("Getting your link needs signal once. After that the QR code works offline.");
  const d = await once(() => request<EnumeratorLink>("/api/public/share-link", { form: phone.formId }, { authorization: `Bearer ${token()?.token ?? ""}` }));
  remember(keys.myLink(phone.formId), d.code);
  return d.code;
}
