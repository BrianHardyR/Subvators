// What the phone remembers in localStorage. The keys are the old app's, so a phone that updates keeps its
// sign-in, language, tracked link and the interview it was in the middle of. Reads are reactive: a screen
// showing who is signed in updates when the phone signs out.
import { ref } from "vue";

const stamp = ref(0);

export function remember(key: string, value: unknown): void {
  try {
    if (value === undefined) localStorage.removeItem(key);
    else localStorage.setItem(key, JSON.stringify(value));
  } catch { /* private mode: kept only while the page is open */ }
  stamp.value++;
}

export function recall<T>(key: string): T | null {
  void stamp.value;
  try {
    const v = localStorage.getItem(key);
    return v === null ? null : (JSON.parse(v) as T);
  } catch {
    return null;
  }
}

/** The enumerator signed in on this phone for a form. */
export type Token = { token: string; name?: string };

export const keys = {
  token: (form: string) => `sv-token:${form}`,
  link: (form: string) => `sv-link:${form}`,
  myLink: (form: string) => `sv-mylink:${form}`,
  lang: (form: string) => `sv-lang:${form}`,
  draft: (form: string, preview: number) => `sv-draft:${form}${preview ? ":preview" : ""}`,
  opened: (form: string, link: string) => `sv-opened:${form}:${link || "main"}`,
  howto: "sv-howto",
};

export const tokenFor = (form: string): Token | null => {
  const t = recall<Token>(keys.token(form));
  return t && t.token ? t : null;
};

/** A random id for an interview, made on the phone so sending it twice is harmless. */
export function uid(): string {
  const b = new Uint8Array(16);
  crypto.getRandomValues(b);
  return btoa(String.fromCharCode(...b)).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}
