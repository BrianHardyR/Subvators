<script setup lang="ts">
// The enquiries dashboard (the "enquiries" scope): how many came in and where from, what they turned into,
// and how fast the team replied. Drawn with Insights' own chart views; tapping a stage or a kind opens the
// inbox filtered to it. Enquiries are never part of Insights itself: these figures come from their own route.
// Under the charts: how many messages the contact form turned away as likely spam lately, by reason.
import { computed, onUnmounted, ref, watch } from "vue";
import { useRouter } from "vue-router";
import BarsView from "@/studio/insights/views/BarsView.vue";
import ColumnsView from "@/studio/insights/views/ColumnsView.vue";
import PageIntro from "@/studio/components/PageIntro.vue";
import QueryState from "@/studio/components/QueryState.vue";
import { usePage } from "@/studio/page.js";
import { keys, useApi } from "@/lib/query.js";
import { plural } from "@/lib/format.js";
import type { Key } from "@/studio/insights/filters.js";
import type { EnquiriesDashboard, Tally } from "@shared/api/enquiries.js";
import "@/studio/insights/insights.css";

usePage({ title: "Enquiries dashboard", back: { to: { name: "enquiries" }, label: "Enquiries" } });
const router = useRouter();
const tz = new Date().getTimezoneOffset();
const dash = useApi<EnquiriesDashboard>([...keys.enquiries, "dashboard"], `/api/enquiries/dashboard?tz=${tz}`);

// The cards' width, for the chart labels.
const box = ref<HTMLElement | null>(null);
const width = ref(320);
const measure = (): void => { const card = box.value?.querySelector<HTMLElement>(".chart"); if (card) width.value = Math.max(240, card.clientWidth - 32); };
const observer = typeof ResizeObserver === "undefined" ? null : new ResizeObserver(measure);
// The charts appear once the figures arrive, so watch for them rather than measuring on mount.
watch(box, (el) => { observer?.disconnect(); if (el) { observer?.observe(el); measure(); } });
onUnmounted(() => observer?.disconnect());

const counts = (list: Tally[]): { key: Key; value: number }[] => list.map((t) => ({ key: t.key, value: t.value }));
const labeller = (list: Tally[]) => (k: Key): string => list.find((t) => t.key === k)?.label ?? String(k);
const d = computed(() => dash.data.value);
const replyTime = computed(() => {
  const h = d.value?.avgReplyHours;
  if (h == null) return "No replies yet";
  if (h < 1) return "Under an hour";
  if (h < 48) return `${Math.round(h)} hours`;
  return `${Math.round(h / 24)} days`;
});
const conversion = computed(() => (d.value?.conversion == null ? "None decided yet" : `${Math.round(d.value.conversion * 100)}%`));
const openStages = computed(() => (d.value?.byStage ?? []).filter((s) => ["new", "contacted", "in_conversation"].includes(s.key)));
const toInbox = (query: Record<string, string>): void => { void router.push({ name: "enquiries", query }); };
</script>

<template>
  <PageIntro title="Enquiries dashboard" lead="Where enquiries come from, what they turn into, and how quickly the team replies." tour="enquiries-dashboard" />
  <QueryState :loading="dash.isPending.value" :error="dash.error.value" label="Counting enquiries…" @retry="dash.refetch()">
    <div v-if="d" ref="box" class="dash">
      <div class="stats">
        <div class="stat"><strong>{{ d.total }}</strong><span>{{ d.total === 1 ? "enquiry" : "enquiries" }} in all</span></div>
        <div class="stat"><strong>{{ d.open }}</strong><span>open now</span></div>
        <div class="stat"><strong>{{ conversion }}</strong><span>won, of {{ plural(d.won + d.notAFit, "decided", "decided") }}</span></div>
        <div class="stat"><strong>{{ replyTime }}</strong><span>on average to the first reply{{ d.replied ? ` (${d.replied})` : "" }}</span></div>
        <div class="stat"><strong>{{ d.overdue }}</strong><span>follow-ups overdue</span></div>
      </div>
      <p v-if="!d.total" class="hint">No enquiries yet. The charts fill in as messages arrive through the website's contact form.</p>
      <div v-else class="cards">
        <section class="panel chart" aria-labelledby="ch-pipe">
          <h2 id="ch-pipe">Open pipeline</h2>
          <p class="hint">Open enquiries by stage. Tap one to see them.</p>
          <BarsView :groups="counts(openStages)" :base="Math.max(1, d.open)" :picked="[]" :label="labeller(openStages)" :width="width" unit="open enquiries" @pick="(k) => toInbox({ stage: String(k) })" />
        </section>
        <section class="panel chart" aria-labelledby="ch-type">
          <h2 id="ch-type">By kind</h2>
          <p class="hint">What people chose on the form. Tap one to see them.</p>
          <BarsView :groups="counts(d.byType)" :base="d.total" :picked="[]" :label="labeller(d.byType)" :width="width" unit="enquiries" @pick="(k) => k !== '-' && toInbox({ type: String(k) })" />
        </section>
        <section class="panel chart" aria-labelledby="ch-source">
          <h2 id="ch-source">By source</h2>
          <p class="hint">The campaign in the link (utm_source), else the site people came from.</p>
          <BarsView :groups="counts(d.bySource)" :base="d.total" :picked="[]" :label="labeller(d.bySource)" :width="width" unit="enquiries" still />
        </section>
        <section class="panel chart" aria-labelledby="ch-month">
          <h2 id="ch-month">By month</h2>
          <p class="hint">Enquiries received in each of the last 12 months.</p>
          <ColumnsView :groups="counts(d.byMonth)" :base="d.total" :picked="[]" :label="labeller(d.byMonth)" :width="width" days unit="enquiries" still />
        </section>
        <section class="panel chart" aria-labelledby="ch-stage">
          <h2 id="ch-stage">Every stage</h2>
          <p class="hint">All enquiries, including those won and not a fit.</p>
          <BarsView :groups="counts(d.byStage)" :base="d.total" :picked="[]" :label="labeller(d.byStage)" :width="width" unit="enquiries" @pick="(k) => toInbox({ stage: String(k) })" />
        </section>
      </div>
      <section class="panel spam" aria-labelledby="ch-spam">
        <h2 id="ch-spam">Spam turned away</h2>
        <p class="hint">
          {{ d.spam.total ? `In the last ${d.spam.days} days, ${plural(d.spam.total, "message was", "messages were")} turned away as likely spam and never reached the inbox.` : `No spam turned away in the last ${d.spam.days} days.` }}
          Only the number is kept, never who sent it.
        </p>
        <ul v-if="d.spam.total" class="spam-list">
          <li v-for="r in d.spam.byReason.filter((x) => x.value)" :key="r.key"><span>{{ r.label }}</span><strong>{{ r.value }}</strong></li>
        </ul>
      </section>
    </div>
  </QueryState>
</template>

<style scoped>
.dash { display: grid; gap: var(--section-gap); }
.cards { display: grid; gap: var(--card-gap); grid-template-columns: repeat(auto-fit, minmax(min(100%, 340px), 1fr)); }
.chart { display: grid; gap: 8px; align-content: start; min-width: 0; }
.chart h2 { margin: 0; font-size: 18px; }
.chart .hint { margin: 0; }
/* Bars here open the inbox: tall enough to tap. */
.chart :deep(.hbar) { min-height: 44px; }
.chart :deep(.htrack) { height: 40px; }
.stats .stat strong { font-size: 1.6rem; }
.spam { display: grid; gap: 8px; }
.spam h2 { margin: 0; font-size: 18px; }
.spam .hint { margin: 0; }
.spam-list { display: grid; gap: 4px; margin: 0; padding: 0; list-style: none; max-width: 420px; }
.spam-list li { display: flex; justify-content: space-between; gap: 12px; padding: 6px 0; border-top: 1px solid var(--line); }
</style>
