<script setup lang="ts">
// Home: what is happening across the surveys. Recent forms, live forms with today's answers,
// things that need attention, shortcuts, and recent searches. Counts update by themselves.
// Each part shows only for those whose scopes cover it (the server leaves out the rest, see api/_routes/home.ts);
// people who can see enquiries get a card with how many are new and the follow-ups that are overdue.
import { computed, nextTick, ref, watch } from "vue";
import { RouterLink, useRouter, type RouteLocationRaw } from "vue-router";
import Icon, { type IconName } from "@/studio/components/Icon.vue";
import QueryState from "@/studio/components/QueryState.vue";
import { openSearch, recentSearches } from "@/studio/components/home/search.js";
import { usePage } from "@/studio/page.js";
import { useCan, useMe } from "@/studio/session.js";
import { postJson } from "@/lib/api.js";
import { keys, useApi } from "@/lib/query.js";
import { ago, formLink, plural, statusOf } from "@/lib/format.js";
import { openShare } from "@/lib/share.js";
import { runTour } from "@/lib/tour.js";
import type { Attention, AttentionKind, HomeReply, InProgress } from "@shared/api/home.js";
import type { MyLink } from "@shared/api/forms.js";

usePage({ title: "Home" });
const router = useRouter();
const me = useMe();
const can = useCan();
const home = useApi<HomeReply>(keys.home, "/api/home");

const ATTENTION_ICON: Record<AttentionKind, IconName> = { translation: "lang", quiet: "clock", publish: "publish", empty: "share", target: "flag", team: "key" };
/** Each kind of reminder opens the page where it can be dealt with. */
function attentionTo(a: Attention): RouteLocationRaw {
  if (!a.form) return { name: "members" };
  const params = { form: a.form };
  switch (a.kind) {
    case "translation": return { name: "form-edit", params };
    case "publish": case "target": return { name: "form-publishing", params };
    case "quiet": return { name: "form-enumerators", params };
    default: return { name: "form", params };
  }
}
const attention = computed(() => home.data.value?.attention ?? []);
const enquiries = computed(() => home.data.value?.enquiries);
const dueDay = (d: string): string => new Date(d + "T00:00:00").toLocaleDateString(undefined, { weekday: "short", day: "numeric", month: "short" });

const sparkLabel = (f: InProgress): string => `Answers per day over the last 7 days: ${f.week.join(", ")}`;
const sparkHeights = (f: InProgress): number[] => { const max = Math.max(1, ...f.week); return f.week.map((n) => Math.max(4, Math.round((n / max) * 100))); };
const pct = (f: InProgress): number => (f.target ? Math.min(100, Math.round((f.responses / f.target) * 100)) : 0);

// Share a form: your own link ("Shared by <you>", so the team sees who brought answers in) with a QR
// code to show or print. Forms only enumerators fill in share the main link, for enumerators to open.
const sharing = ref<string | null>(null);
async function share(f: InProgress): Promise<void> {
  let url = formLink(f.id), note = "Enumerators open this link, then sign in with their code.";
  if (f.mode !== "interviewer") {
    sharing.value = f.id;
    try {
      const r = await postJson<MyLink>("/api/forms/links", { form: f.id, mine: true });
      url = formLink(f.id, r.link.id);
      note = "Your own link: answers through it count as shared by you. Show the QR code for people to scan, or send the link. For a link without your name, use the main link under the form's Links.";
    } catch (err) {
      note = `Couldn't get your own link (${err instanceof Error ? err.message : String(err)}), so this is the main link.`;
    } finally {
      sharing.value = null;
    }
  }
  await openShare({ title: `Share “${f.title}”`, url, note, file: f.id, label: f.title, shareTitle: f.title });
}

// Shortcuts to what this person can do; the section shows when there is more than Team in it.
const tiles = computed(() => [
  ...(can("forms") ? [
    { key: "new", to: { name: "form-new" }, icon: "plus" as IconName, label: "New form" },
    { key: "ai", to: { name: "form-new", query: { ai: "" } }, icon: "spark" as IconName, label: "Draft with AI", gold: true },
    { key: "forms", to: { name: "forms" }, icon: "forms" as IconName, label: "Forms" },
  ] : []),
  ...(!can("forms") && can("results") ? [{ key: "insights", to: { name: "insights" }, icon: "chart" as IconName, label: "Insights" }] : []),
  ...(!can("forms") && can("enumerators") ? [{ key: "enumerators", to: { name: "enumerators" }, icon: "person" as IconName, label: "Enumerators" }] : []),
  ...(!can("forms") && can("enquiries") ? [{ key: "enquiries", to: { name: "enquiries" }, icon: "mail" as IconName, label: "Enquiries" }] : []),
  { key: "team", to: { name: "team" }, icon: "team" as IconName, label: "Team" },
] satisfies { key: string; to: RouteLocationRaw; icon: IconName; label: string; gold?: boolean }[]);

// The first-visit tour, once Home has something to point at.
watch(() => home.data.value, async (d) => {
  if (!d) return;
  await nextTick();
  const setup = me.data.value?.email === "breakglass";
  runTour("home", [
    { title: "Welcome to Studio", text: "This is where the team makes survey forms, sends them out and sees the results. This short tour shows you around; it takes under a minute." },
    { target: ".a-search", title: "Search everything", text: "Find a form, a question, a team member, or what people wrote in their answers. It understands meaning, so searching “radio reception” also finds “signal problems”." },
    { target: ".a-recent", title: "Your recent forms", text: "The forms worked on most recently. Tap one to open its page: answers, publishing, links and enumerators." },
    { target: ".a-tiles", title: "Make and run", text: "Start a form from scratch or let AI draft one from a brief, see every form, or look after the team and enumerators." },
    { target: '.tabbar a[href$="/forms"]', title: "Forms", text: "Every form in one list, with its status: draft, live or closed." },
    { target: '.tabbar a[href$="/insights"]', title: "Insights", text: "Charts for each form. Tap any chart to filter all the others, for example to see only women in Kakuma." },
    setup
      ? { target: '.tabbar a[href$="/team"]', title: "Add your team first", text: "You're using the setup account. Open Team › Members to add each person with their own email; they get a temporary password and choose their own when they first sign in." }
      : { target: '.tabbar a[href$="/team"]', title: "Team and settings", text: "Your account, the team, enumerators and settings, each in its own section. The how-to guides and this tour are under Team › Help." },
  ], { label: "Studio tour", doneLabel: "Start using Studio" });
}, { immediate: true });
</script>

<template>
  <h1 class="sr-only">Studio</h1>
  <button class="searchbar a-search" type="button" @click="openSearch(router)">
    <Icon name="search" /><span>Search forms, answers, people</span>
  </button>

  <QueryState :loading="home.isPending.value" :error="home.error.value" label="Loading your forms…" @retry="home.refetch()">
    <template v-if="home.data.value">
      <div v-if="can('forms')" class="sect a-recent">
        <div class="secthead"><h2>Recent forms</h2><RouterLink :to="{ name: 'forms' }">All forms</RouterLink></div>
        <div class="recents" role="list">
          <div v-if="!home.data.value.recent.length" class="recent empty" role="listitem">
            <strong>No forms yet</strong><span>Start with New form below, or let AI draft one from a brief.</span>
          </div>
          <RouterLink v-for="(f, i) in home.data.value.recent" :key="f.id" class="recent" :class="{ lead: i === 0 }" role="listitem" :to="{ name: 'form', params: { form: f.id } }">
            <span class="recenttop"><Icon :name="f.mode === 'self' ? 'forms' : 'team'" /><span class="badge" :class="{ live: statusOf(f).live }">{{ statusOf(f).text }}</span></span>
            <strong>{{ f.title }}</strong>
            <span class="meta">{{ plural(f.responses, "answer", "answers") }} · {{ ago(f.updated) }}</span>
          </RouterLink>
        </div>
      </div>

      <div v-if="home.data.value.inProgress.length" class="sect a-progress">
        <div class="secthead"><h2>In progress</h2><RouterLink v-if="can('results')" :to="{ name: 'insights' }">All insights</RouterLink></div>
        <div class="progress" role="list">
          <article v-for="f in home.data.value.inProgress" :key="f.id" class="pcard" role="listitem">
            <div class="phead"><span class="livedot">Live</span><h3><RouterLink class="plink" :to="can('forms') ? { name: 'form', params: { form: f.id } } : { name: 'insights-form', params: { form: f.id } }">{{ f.title }}</RouterLink></h3></div>
            <div class="pnums">
              <span class="big">{{ f.today }}</span><span>{{ f.today === 1 ? "answer today" : "answers today" }}</span>
              <div class="spark" role="img" :aria-label="sparkLabel(f)">
                <span v-for="(h, i) in sparkHeights(f)" :key="i" :class="{ today: i === 6 }" :style="{ height: h + '%' }" />
              </div>
            </div>
            <template v-if="f.target">
              <div class="meter" role="progressbar" aria-valuemin="0" :aria-valuemax="f.target" :aria-valuenow="f.responses" aria-label="Progress towards the sample target"><span :style="{ width: pct(f) + '%' }" /></div>
              <p class="pmeta">{{ f.responses }} of {{ f.target }} towards the sample target<template v-if="f.lastAnswer"> · last answer {{ ago(f.lastAnswer) }}</template></p>
            </template>
            <p v-else class="pmeta">{{ plural(f.responses, "answer", "answers") }} in total<template v-if="f.lastAnswer"> · last {{ ago(f.lastAnswer) }}</template> · no target set yet</p>
            <div class="pacts">
              <RouterLink v-if="can('results')" class="button small gold" :to="{ name: 'insights-form', params: { form: f.id } }"><Icon name="chart" />Open Insights</RouterLink>
              <button v-if="can('forms')" class="button small ghost" type="button" :disabled="sharing === f.id" @click="share(f)"><Icon name="share" />{{ sharing === f.id ? "Getting your link…" : "Share link" }}</button>
            </div>
          </article>
        </div>
      </div>

      <div v-if="enquiries" class="sect a-enquiries">
        <div class="secthead"><h2>Enquiries</h2><RouterLink :to="{ name: 'enquiries' }">All enquiries</RouterLink></div>
        <ul class="attention">
          <li>
            <RouterLink class="row-card" :to="{ name: 'enquiries', query: enquiries.fresh ? { stage: 'new' } : {} }">
              <span class="ic" :class="{ gold: enquiries.fresh > 0 }"><Icon name="mail" /></span>
              <span class="txt"><strong>{{ enquiries.fresh ? plural(enquiries.fresh, "new enquiry", "new enquiries") : "No new enquiries" }}</strong><span>From the website's contact form</span></span><Icon name="chevron" />
            </RouterLink>
          </li>
          <li v-for="o in enquiries.overdue" :key="o.id">
            <RouterLink class="row-card" :to="{ name: 'enquiry', params: { id: o.id } }">
              <span class="ic warn"><Icon name="clock" /></span>
              <span class="txt"><strong>Follow up with {{ o.name }}</strong><span>{{ o.organisation ? `${o.organisation} · ` : "" }}was due {{ dueDay(o.followUp) }}</span></span><Icon name="chevron" />
            </RouterLink>
          </li>
        </ul>
      </div>

      <div v-if="attention.length" class="sect a-attention">
        <h2>Needs attention</h2>
        <ul class="attention">
          <li v-for="(a, i) in attention.slice(0, 6)" :key="i">
            <RouterLink class="row-card" :to="attentionTo(a)">
              <span class="ic" :class="{ gold: a.kind === 'translation' || a.kind === 'target', warn: a.kind === 'quiet' }"><Icon :name="ATTENTION_ICON[a.kind]" /></span>
              <span class="txt"><strong>{{ a.title }}</strong><span>{{ a.sub }}</span></span><Icon name="chevron" />
            </RouterLink>
          </li>
          <li v-if="attention.length > 6" class="hint">And {{ attention.length - 6 }} more.</li>
        </ul>
      </div>
    </template>
  </QueryState>

  <div v-if="tiles.length > 1" class="sect a-tiles">
    <h2>Make and run</h2>
    <div class="tiles">
      <RouterLink v-for="t in tiles" :key="t.key" class="tile" :to="t.to"><span class="ic" :class="{ gold: t.gold }"><Icon :name="t.icon" /></span>{{ t.label }}</RouterLink>
    </div>
  </div>

  <div v-if="recentSearches.length" class="sect a-searches">
    <h2>Recently searched</h2>
    <div class="pills">
      <button v-for="s in recentSearches.slice(0, 6)" :key="s" type="button" @click="openSearch(router, s)"><Icon name="history" />{{ s }}</button>
    </div>
  </div>
</template>

<style scoped>
.tile { color: var(--ink); text-decoration: none; font: 600 15px var(--sans); }
.plink { color: inherit; text-decoration: none; }
.plink:hover { text-decoration: underline; }
.pacts .button { display: inline-flex; align-items: center; justify-content: center; gap: 8px; text-decoration: none; }
</style>
