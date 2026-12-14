<script setup lang="ts">
// One enquiry: who wrote and what they said, replying by email or phone, and working on it (the stage, an
// owner, a day to follow up, notes) with its history. Seeing it needs "enquiries"; changing anything needs
// "enquiries.manage", and without it the controls aren't shown (the page says why). Opening it marks it read.
import { computed, ref } from "vue";
import { RouterLink, useRoute, useRouter } from "vue-router";
import ErrorLine from "@/studio/components/ErrorLine.vue";
import ListRow from "@/studio/components/ListRow.vue";
import PageIntro from "@/studio/components/PageIntro.vue";
import QueryState from "@/studio/components/QueryState.vue";
import SectionList from "@/studio/components/SectionList.vue";
import { usePage } from "@/studio/page.js";
import { useCan } from "@/studio/session.js";
import { keys, useApi, useSend } from "@/lib/query.js";
import { confirmDialog } from "@/lib/dialog.js";
import { ApiError } from "@/lib/api.js";
import { ago, when } from "@/lib/format.js";
import { stageLabel, type Stage } from "@shared/enquiries.js";
import type { EnquiryDeleted, EnquiryReply, EnquiryUpdated } from "@shared/api/enquiries.js";

type Change = { id: string; stage?: Stage; owner?: string | null; followUp?: string | null; note?: string };

const route = useRoute();
const router = useRouter();
const can = useCan();
const manage = computed(() => can("enquiries.manage"));
const id = computed(() => String(route.params.id ?? ""));
const reply = useApi<EnquiryReply>(() => [...keys.enquiries, "one", id.value], () => `/api/enquiries/get?id=${encodeURIComponent(id.value)}`);
const e = computed(() => reply.data.value?.enquiry);
/** A deleted enquiry (404) shows "not found" rather than an error to retry. */
const shownError = computed(() => (reply.error.value instanceof ApiError && reply.error.value.status === 404 ? null : reply.error.value));
usePage(() => ({ title: e.value?.name ?? "Enquiry", back: { to: { name: "enquiries" }, label: "Enquiries" } }));

const change = useSend<EnquiryUpdated, Change>("/api/enquiries/update");
const remove = useSend<EnquiryDeleted, { id: string }>("/api/enquiries/delete");
const save = (body: Omit<Change, "id">): Promise<unknown> => change.mutateAsync({ id: id.value, ...body }).catch(() => null);

const lead = computed(() => {
  const x = e.value;
  return x ? [x.organisation, x.typeLabel || "No kind given", `received ${ago(x.created)}`].filter(Boolean).join(" · ") : "";
});
const mailto = computed(() => {
  const x = e.value;
  if (!x) return "";
  const subject = `Your enquiry to Subvators Hub${x.typeLabel ? ` (${x.typeLabel})` : ""}`;
  const quoted = x.message ? `\n\n\nOn ${new Date(x.created).toLocaleDateString(undefined, { day: "numeric", month: "long", year: "numeric" })} you wrote:\n> ${x.message.replace(/\n/g, "\n> ")}` : "";
  return `mailto:${x.email}?subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(`Dear ${x.name},${quoted}`.slice(0, 1800))}`;
});
const tel = computed(() => (e.value?.phone ? `tel:${e.value.phone.replace(/[^+0-9]/g, "")}` : ""));
const cameFrom = computed(() => {
  const s = e.value?.source;
  if (!s) return [];
  return [
    s.page ? { label: "Page", value: s.page } : null,
    s.via ? { label: "Button that led to the form", value: s.via } : null,
    s.referrer ? { label: "Came from", value: s.referrer } : null,
    s.utmSource || s.utmMedium || s.utmCampaign ? { label: "Campaign", value: [s.utmSource, s.utmMedium, s.utmCampaign].filter(Boolean).join(" · ") } : null,
  ].filter((x): x is { label: string; value: string } => x !== null);
});
const notes = computed(() => (reply.data.value?.notes ?? []).filter((n) => n.kind === "note"));
const history = computed(() => (reply.data.value?.notes ?? []).filter((n) => n.kind === "event").slice().reverse());
const ownerOptions = computed(() => {
  const list = reply.data.value?.owners ?? [];
  const x = e.value;
  // Someone who owned it but can no longer see enquiries is still shown as its owner.
  return x?.owner && !list.some((o) => o.email === x.owner) ? [...list, { email: x.owner, name: x.ownerName ?? x.owner }] : list;
});

const draft = ref("");
async function addNote(): Promise<void> {
  const text = draft.value.trim();
  if (!text) return;
  const ok = await save({ note: text });
  if (ok) draft.value = "";
}
async function setStage(stage: Stage): Promise<void> {
  if (stage !== e.value?.stage) await save({ stage });
}
async function del(): Promise<void> {
  const x = e.value;
  if (!x) return;
  const sure = await confirmDialog({ title: `Delete the enquiry from ${x.name}?`, body: "The message, its notes and its history are deleted for everyone. This can't be undone.", ok: "Delete", danger: true });
  if (!sure) return;
  const ok = await remove.mutateAsync({ id: x.id }).catch(() => null);
  if (ok) await router.replace({ name: "enquiries" });
}
</script>

<template>
  <QueryState :loading="reply.isPending.value" :error="shownError" label="Loading the enquiry…" @retry="reply.refetch()">
    <template v-if="e">
      <PageIntro :title="e.name" :lead="lead" tour="enquiry" />
      <div class="actions-row" data-tour="enq-reply">
        <a class="button" :href="mailto">Reply by email</a>
        <a v-if="tel" class="button outline" :href="tel">Call {{ e.phone }}</a>
      </div>

      <section class="panel msg" aria-labelledby="enq-msg">
        <h2 id="enq-msg">Message</h2>
        <p v-if="e.message" class="text">{{ e.message }}</p>
        <p v-else class="hint">No message: the form didn't ask for one.</p>
      </section>

      <SectionList heading="Details">
        <li class="static"><small>Email</small><a :href="`mailto:${e.email}`">{{ e.email }}</a></li>
        <li v-if="e.phone" class="static"><small>Phone</small><a :href="tel">{{ e.phone }}</a></li>
        <li v-if="e.organisation" class="static"><small>Organisation</small><span>{{ e.organisation }}</span></li>
        <li class="static"><small>Kind</small><span>{{ e.typeLabel || "Not given" }}</span></li>
        <li class="static"><small>Received</small><span>{{ when(e.created) }}</span></li>
        <li class="static"><small>Agreed to be contacted</small><span>{{ when(e.consentAt) }}</span></li>
        <li v-for="c in cameFrom" :key="c.label" class="static"><small>{{ c.label }}</small><span>{{ c.value }}</span></li>
      </SectionList>

      <section class="panel work" aria-labelledby="enq-work">
        <h2 id="enq-work">Where it is</h2>
        <template v-if="manage">
          <div class="pills" role="group" aria-label="Stage">
            <button v-for="s in reply.data.value?.stages ?? []" :key="s.id" type="button" :aria-pressed="e.stage === s.id" :disabled="change.isPending.value" @click="setStage(s.id)">{{ s.label }}</button>
          </div>
          <div class="grid2">
            <div class="field">
              <label for="enq-owner">Owner</label>
              <select id="enq-owner" :value="e.owner ?? ''" :disabled="change.isPending.value" @change="save({ owner: ($event.target as HTMLSelectElement).value || null })">
                <option value="">Nobody yet</option>
                <option v-for="o in ownerOptions" :key="o.email" :value="o.email">{{ o.name }}</option>
              </select>
            </div>
            <div class="field">
              <label for="enq-follow">Follow up on</label>
              <div class="dayrow">
                <input id="enq-follow" type="date" :value="e.followUp ?? ''" :disabled="change.isPending.value" @change="save({ followUp: ($event.target as HTMLInputElement).value || null })">
                <button v-if="e.followUp" class="button small outline" type="button" @click="save({ followUp: null })">Clear</button>
              </div>
            </div>
          </div>
        </template>
        <ul v-else class="facts">
          <li><small>Stage</small><b>{{ stageLabel(e.stage) }}</b></li>
          <li><small>Owner</small><b>{{ e.ownerName ?? "Nobody yet" }}</b></li>
          <li><small>Follow up on</small><b>{{ e.followUp ? new Date(e.followUp + "T00:00:00").toLocaleDateString(undefined, { day: "numeric", month: "short", year: "numeric" }) : "Not set" }}</b></li>
        </ul>
        <p class="hint">
          {{ e.firstReplyAt ? `First reply ${when(e.firstReplyAt)}.` : "No reply recorded yet: moving it to Contacted or In conversation records one." }}
          <template v-if="!manage"> You can see enquiries; moving them on, owners and notes need Work on enquiries (ask an admin).</template>
        </p>
        <ErrorLine :error="change.error.value" />
      </section>

      <section class="panel notes-box" aria-labelledby="enq-notes">
        <h2 id="enq-notes">Notes</h2>
        <ul v-if="notes.length" class="notelist">
          <li v-for="n in notes" :key="n.id"><p class="text">{{ n.text }}</p><small>{{ n.authorName ?? "Someone" }} · {{ when(n.at) }}</small></li>
        </ul>
        <p v-else class="hint">No notes yet.</p>
        <form v-if="manage" class="addnote" @submit.prevent="addNote">
          <label for="enq-note">Add a note</label>
          <textarea id="enq-note" v-model="draft" rows="3" maxlength="4000" placeholder="What was said, what happens next" />
          <button class="button small" type="submit" :disabled="!draft.trim() || change.isPending.value">Add note</button>
        </form>
      </section>

      <SectionList heading="History" data-tour="enq-history">
        <li v-for="h in history" :key="h.id" class="static"><span>{{ h.text }}</span><small>{{ h.authorName ?? "Someone" }} · {{ when(h.at) }}</small></li>
        <li class="static"><span>Sent with the website's contact form</span><small>{{ when(e.created) }}</small></li>
      </SectionList>

      <SectionList v-if="manage" heading="Manage">
        <ListRow title="Delete this enquiry" icon="trash" tone="warn" sub="With its notes and history, for everyone" @click="del" />
      </SectionList>
      <ErrorLine :error="remove.error.value" />
    </template>
    <template v-else>
      <PageIntro title="Enquiry not found" lead="It may have been deleted, or the link is out of date." />
      <RouterLink class="button outline" :to="{ name: 'enquiries' }">Back to Enquiries</RouterLink>
    </template>
  </QueryState>
</template>

<style scoped>
.panel { display: grid; gap: 12px; }
.panel h2 { margin: 0; }
.text { margin: 0; white-space: pre-wrap; overflow-wrap: anywhere; }
.static a, .static span { overflow-wrap: anywhere; }
.static a { color: var(--forest); font-weight: 600; display: inline-flex; align-items: center; min-height: 44px; }
.work .field, .addnote { display: grid; gap: 6px; margin: 0; }
.dayrow { display: flex; gap: 8px; align-items: center; }
.dayrow input { flex: 1 1 auto; min-width: 0; box-sizing: border-box; min-height: 48px; margin: 0; padding: 10px 12px; border: 1px solid var(--ink); border-radius: var(--radius); background: var(--white); color: var(--ink); font: 16px var(--sans); }
.facts { list-style: none; margin: 0; padding: 0; display: grid; gap: 8px; grid-template-columns: repeat(auto-fit, minmax(140px, 1fr)); }
.facts li { display: grid; gap: 2px; }
.facts small, .notelist small { color: var(--muted); font-size: 14px; }
.notelist { list-style: none; margin: 0; padding: 0; display: grid; gap: 12px; }
.notelist li { display: grid; gap: 4px; padding-bottom: 12px; border-bottom: 1px solid var(--line); }
.addnote .button { justify-self: start; }
</style>
