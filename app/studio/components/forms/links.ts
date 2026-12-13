// The Links pages share one read of the form's links, and the same way of writing their numbers.
import { computed, type MaybeRefOrGetter, toValue } from "vue";
import type { FormLinks } from "@shared/api/forms.js";
import { keys, useApi } from "@/lib/query.js";

export const useLinks = (form: MaybeRefOrGetter<string>) =>
  useApi<FormLinks>(() => keys.links(toValue(form)), () => `/api/forms/links?form=${encodeURIComponent(toValue(form))}`, { enabled: computed(() => Boolean(toValue(form))) });

/** "12 opened · 5 answers · 42%" (the share of phones that opened it and sent an answer). */
export function linkNumbers(x: { opens: number; answers: number }): string {
  const rate = x.opens && x.answers <= x.opens ? ` · ${Math.round((100 * x.answers) / x.opens)}%` : "";
  return `${x.opens.toLocaleString()} opened · ${x.answers.toLocaleString()} ${x.answers === 1 ? "answer" : "answers"}${rate}`;
}

/** The address part a link page uses for the main link. */
export const MAIN = "main";
