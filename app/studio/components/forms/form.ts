// The Forms pages read one form from the forms list (kept fresh by live updates), by the :form in the address.
import { computed, type ComputedRef } from "vue";
import { useRoute } from "vue-router";
import type { FormsList, FormSummary } from "@shared/api/forms.js";
import { keys, useApi } from "@/lib/query.js";
import { formLink } from "@/lib/format.js";
import { postJson } from "@/lib/api.js";
import { openShare } from "@/lib/share.js";
import type { MyLink } from "@shared/api/forms.js";

export function useFormFromRoute() {
  const route = useRoute();
  const id = computed(() => String(route.params.form ?? ""));
  const list = useApi<FormsList>(keys.forms, "/api/forms");
  const form: ComputedRef<FormSummary | undefined> = computed(() => list.data.value?.forms.find((f) => f.id === id.value));
  /** Taking answers: published and not closed. */
  const live = computed(() => Boolean(form.value?.published) && form.value?.status !== "closed");
  const missing = computed(() => Boolean(list.data.value) && !form.value);
  return { id, list, form, live, missing };
}

/** Respondents fill it in themselves (alone, or as well as enumerators). */
export const respondentsAnswer = (f: Pick<FormSummary, "mode">): boolean => f.mode === "self" || f.mode === "both";
/** Enumerators collect answers for it. */
export const enumeratorsAnswer = (f: Pick<FormSummary, "mode">): boolean => f.mode === "interviewer" || f.mode === "both";

/**
 * Share a form: for forms respondents fill in, your own link ("Shared by <you>"), so answers through it count
 * as shared by you; for enumerator-only forms, the main link enumerators open before signing in.
 */
export async function shareForm(f: Pick<FormSummary, "id" | "title" | "mode">): Promise<void> {
  let url = formLink(f.id);
  let note = "Enumerators open this link, then sign in with their code.";
  if (f.mode !== "interviewer") {
    try {
      const r = await postJson<MyLink>("/api/forms/links", { form: f.id, mine: true });
      url = formLink(f.id, r.link.id);
      note = "Your own link: answers through it count as shared by you. Show the QR code for people to scan, or send the link. For a link without your name, use the main link under Links.";
    } catch (err) {
      note = `Couldn't get your own link (${err instanceof Error ? err.message : String(err)}), so this is the main link.`;
    }
  }
  await openShare({ title: `Share “${f.title}”`, url, note, file: f.id, label: f.title, shareTitle: f.title });
}
