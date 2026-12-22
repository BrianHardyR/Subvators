<script setup lang="ts">
// The search sheet. Instant matching on this device for forms, people and settings; the server adds
// matches by meaning and by question number (Q4) from /api/search: questions, written answers and the analysis
// (findings, saved models, AI themes), each opening its place in Insights. Only what the person's scopes cover is
// offered: forms with forms or results, written answers with results, members and setup for admins.
import { computed, nextTick, onMounted, onUnmounted, ref, watch } from "vue";
import EmptyState from "./EmptyState.vue";
import { scrollToId } from "@/lib/scroll-to.js";
import { useRouter, type RouteLocationRaw } from "vue-router";
import Icon, { type IconName } from "./Icon.vue";
import { recentSearches, rememberSearch, startWith } from "./home/search.js";
import { ApiError, getJson, postJson } from "@/lib/api.js";
import { keys, useApi } from "@/lib/query.js";
import { plural, statusOf } from "@/lib/format.js";
import { signOut as endSession, useCan } from "@/studio/session.js";
import { alertDialog } from "@/lib/dialog.js";
import type { FormsList } from "@shared/api/forms.js";
import type { MembersReply } from "@shared/api/team-members.js";
import type { SearchKind, SearchReply } from "@shared/api/search.js";

const emit = defineEmits<{ close: [] }>();
const router = useRouter();
const can = useCan();
const admin = computed(() => can("team"));
const seesForms = computed(() => can(["forms", "results"]));
const forms = useApi<FormsList>(keys.forms, "/api/forms", { enabled: seesForms });
// A form opens its own page, or its dashboard for someone who only sees results.
const formTo = (form: string, query: Record<string, string> = {}): RouteLocationRaw =>
  can("forms") ? { name: "form", params: { form } } : { name: "insights-form", params: { form }, query };
const members = useApi<MembersReply>(keys.team, "/api/team", { enabled: admin });

type Scope = "all" | "forms" | "answers" | "analysis" | "team";
type Kind = "forms" | "questions" | "answers" | "analysis" | "team" | "recent";
/** One result: it opens a page (to), another page of the site (href), or does something (run). */
type Item = {
  kind: Kind; icon: IconName; title: string; sub: string;
  words?: string; tags?: string;
  to?: RouteLocationRaw; href?: string; run?: () => void | Promise<void>;
  all?: boolean;
};

const SCOPES = computed<{ id: Scope; label: string }[]>(() => [
  { id: "all", label: "All" },
  ...(seesForms.value ? [{ id: "forms" as const, label: "Forms" }] : []),
  ...(can("results") ? [{ id: "answers" as const, label: "Answers" }, { id: "analysis" as const, label: "Analysis" }] : []),
  { id: "team", label: "Team and settings" },
]);
/** How each kind of server result is shown: findings, saved models and AI themes are the analysis. */
const RESULT: Record<SearchKind, { kind: Kind; icon: IconName }> = {
  form: { kind: "forms", icon: "forms" }, question: { kind: "questions", icon: "forms" }, answer: { kind: "answers", icon: "quote" },
  finding: { kind: "analysis", icon: "link" }, model: { kind: "analysis", icon: "flask" }, theme: { kind: "analysis", icon: "v-groups" },
};
const q = ref(startWith.value);
startWith.value = "";
const scope = ref<Scope>("all");
const remote = ref<Item[] | null>(null);
/** Search by meaning: waiting (and slow once the models are loading), done, or failed with a reason. */
const remoteState = ref<"loading" | "slow" | "ok" | "failed" | null>(null);
const extra = ref<string | null>(null);
const box = ref<HTMLElement | null>(null);
const input = ref<HTMLInputElement | null>(null);
const opener = document.activeElement instanceof HTMLElement ? document.activeElement : null;

async function signOut(): Promise<void> {
  try {
    await endSession();
    await router.replace({ name: "sign-in" });
  } catch (err) {
    await alertDialog({ title: "Still signed in", body: err instanceof Error ? err.message : String(err) });
  }
}

function commands(): Item[] {
  const list: Item[] = [
    ...(can("forms") ? [{ kind: "team", icon: "plus", title: "New form", sub: "Start blank or draft with AI", words: "new form create make start survey questionnaire blank draft ai write", to: { name: "form-new" } } satisfies Item] : []),
    { kind: "team", icon: "key", title: "Change your password", sub: "Team · you", words: "password change account sign security", to: { name: "new-password", query: { change: "" } } },
    ...(can("enumerators") ? [{ kind: "team", icon: "phone", title: "Enumerators", sub: "Team · the field team and their codes", words: "enumerators interviewers field team codes code", to: { name: "enumerators" } } satisfies Item] : []),
    ...(can("enquiries") ? [
      { kind: "team", icon: "mail", title: "Enquiries", sub: "Team · website · messages from the contact form", words: "enquiries enquiry inquiries contact form messages message partners partner leads crm inbox", to: { name: "enquiries" } } satisfies Item,
      { kind: "team", icon: "chart", title: "Enquiries dashboard", sub: "Team · website · sources, conversion, reply times", words: "enquiries dashboard sources conversion won reply time pipeline crm", to: { name: "enquiries-dashboard" } } satisfies Item,
    ] : []),
    ...(can("website") ? [{ kind: "team", icon: "globe", title: "Web settings", sub: "Team · website · buttons, contact email, social links", words: "website web site settings homepage home page buttons button contact email social instagram linkedin facebook x twitter youtube whatsapp tiktok footer links contact form", to: { name: "web-settings" } } satisfies Item] : []),
    { kind: "team", icon: "plug", title: "Connections", sub: "Team · database, AI help and search", words: "connections database ai status settings health claude search", to: { name: "connections" } },
    { kind: "team", icon: "help", title: "Help", sub: "Team · how-to guides", words: "help guide guides how tour tutorial", to: { name: "help" } },
    { kind: "team", icon: "signout", title: "Sign out", sub: "Team · you", words: "sign out log logout exit", run: signOut },
  ];
  if (admin.value) {
    list.push(
      { kind: "team", icon: "team", title: "Add a team member", sub: "Team · members · makes a temporary password", words: "add new team member person people invite user staff colleague account create", to: { name: "member-new" } },
      { kind: "team", icon: "shield", title: "Privacy notice", sub: "Team · setup · what respondents are told", words: "privacy notice gdpr retention keep delete controller contact", to: { name: "privacy" } },
      { kind: "team", icon: "database", title: "Your data", sub: "Team · setup · backup", words: "data backup download export stored", to: { name: "data" } },
    );
  }
  return list;
}

function formItem(f: FormsList["forms"][number], sub?: string): Item {
  return {
    kind: "forms", icon: f.mode === "self" ? "forms" : "team", title: f.title,
    sub: sub ?? `Form · ${statusOf(f).text} · ${plural(f.responses, "answer", "answers")}`,
    words: `${f.id} ${f.mode}`, tags: "form survey", to: formTo(f.id),
  };
}

const escapeRe = (t: string): string => t.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
const wordStart = (hay: string, t: string): boolean => new RegExp(`(^|[^\\p{L}\\p{N}])${escapeRe(t)}`, "u").test(hay);

function localMatches(text: string): Item[] {
  const terms = text.toLowerCase().split(/\s+/).filter(Boolean);
  if (!terms.length) return [];
  const items: Item[] = [
    ...(forms.data.value?.forms ?? []).map((f) => formItem(f)),
    ...(members.data.value?.members ?? []).map((m): Item => ({
      kind: "team", icon: "person", title: m.name,
      sub: `Team · ${m.role === "admin" ? "admin" : "member"}${m.disabled ? " · disabled" : ""}`,
      words: m.breakglass ? "setup account breakglass" : m.email, tags: "team member person",
      to: { name: "member", params: { email: m.email } },
    })),
    ...commands(),
  ];
  // Each word typed scores where it is found: at the start of a word in the title (3), at the start
  // of a word in the item's own keywords (2), only inside a word (1), or in generic tags such as
  // "team member" that every person has (1). Items that match every word typed come first.
  return items.map((it) => {
    const title = it.title.toLowerCase(), words = (it.words ?? "").toLowerCase(), tags = (it.tags ?? "").toLowerCase();
    let score = 0, hit = 0;
    for (const t of terms) {
      const s = wordStart(title, t) ? 3 : wordStart(words, t) ? 2 : `${title} ${words}`.includes(t) ? 1 : wordStart(tags, t) ? 1 : 0;
      if (s) hit++;
      score += s;
    }
    if (title.startsWith(text.toLowerCase())) score += 2; // the title starts with what was typed
    return { it: { ...it, all: hit === terms.length }, score };
  }).filter((x) => x.score > 0)
    .sort((a, b) => Number(b.it.all) - Number(a.it.all) || b.score - a.score)
    .map((x) => x.it);
}

const text = computed(() => q.value.trim());
const local = computed(() => localMatches(text.value));
const inScope = (it: Item): boolean => scope.value === "all" || it.kind === scope.value || (scope.value === "forms" && it.kind === "questions");

const searching = computed(() => remoteState.value === "loading" || remoteState.value === "slow");
/** With nothing typed: recent searches and recent forms. Otherwise: things here that match every word, then
 *  what the server found. Things that match only some of the words ("form" in "New form") are shown only
 *  when nothing else is, once the server has answered: otherwise they bury real results. */
const shown = computed<Item[]>(() => {
  if (!text.value) return [];
  const list = [
    ...local.value.filter((it) => it.all && inScope(it)),
    ...(remote.value ?? []).filter(inScope),
  ];
  if (!list.length && !searching.value) list.push(...local.value.filter((it) => !it.all && inScope(it)));
  const seen = new Set<string>();
  return list.filter((it) => { const k = `${it.kind}|${it.title}`; if (seen.has(k)) return false; seen.add(k); return true; });
});
const recentForms = computed(() => (forms.data.value?.forms ?? []).slice(0, 4).map((f) => formItem(f, `Form · ${statusOf(f).text}`)));
/** The one-line state under the search field: a spinner while meaning search runs, then the count. */
const state = computed<{ icon: IconName | "spin"; label: string; more?: string } | null>(() => {
  if (!text.value) return null;
  if (remoteState.value === "slow") return { icon: "spin", label: "Starting search", more: "up to a minute the first time" };
  if (remoteState.value === "loading") return { icon: "spin", label: "Searching by meaning" };
  // Nothing found: the empty state below says so; this line keeps only a note from the server.
  if (!shown.value.length) return extra.value ? { icon: remoteState.value === "failed" ? "stop" : "clock", label: extra.value } : null;
  if (remoteState.value === "failed") return { icon: "stop", label: plural(shown.value.length, "result", "results"), more: extra.value ?? undefined };
  return { icon: remoteState.value === "ok" ? "spark" : "search", label: plural(shown.value.length, "result", "results"), more: extra.value ?? undefined };
});

let seq = 0;
let timer: ReturnType<typeof setTimeout> | undefined;
async function runSearch(): Promise<void> {
  const mine = ++seq;
  remote.value = null;
  remoteState.value = null;
  extra.value = null;
  const t = text.value;
  // From two characters, so a question number such as "Q7" is looked up too (the server's own minimum).
  if (t.length < 2 || scope.value === "team" || !seesForms.value) return;
  remoteState.value = "loading";
  // The first search after a quiet spell loads the models (up to a minute); say so instead of looking stuck.
  const slow = setTimeout(() => { if (mine === seq && remoteState.value === "loading") remoteState.value = "slow"; }, 4000);
  try {
    const data = await getJson<SearchReply>(`/api/search?q=${encodeURIComponent(t)}&scope=${scope.value}`);
    if (mine !== seq) return;
    remote.value = data.results.map((r): Item => {
      const shown = RESULT[r.kind], test = r.link?.test ? { test: "1" } : {};
      return {
        kind: shown.kind, icon: shown.icon,
        title: r.kind === "answer" ? `“${r.text}”` : r.text,
        sub: `${r.sub}${r.more ? ` · +${r.more} more like this` : ""}${r.test ? (r.kind === "answer" ? " · test answer" : shown.kind === "analysis" ? " · from test answers" : "") : ""}`,
        // A question, an answer or the analysis opens its place in Insights; a form opens its own page.
        to: r.link && can("results")
          ? r.link.page === "questions"
            ? { name: "insights-questions", params: { form: r.form }, query: test, hash: r.link.hash ?? "" }
            : { name: "insights-analysis", params: { form: r.form }, query: { ...test, ...(r.link.model ? { view: "models", model: r.link.model } : {}) }, hash: r.link.hash ?? "" }
          : formTo(r.form),
      };
    });
    remoteState.value = "ok";
    extra.value = data.note ?? null;
  } catch (err) {
    if (mine !== seq) return;
    remoteState.value = "failed";
    extra.value = err instanceof ApiError && err.status
      ? (err.status === 404 ? null : err.message || "Search by meaning isn't available right now.")
      : "Couldn't reach search by meaning.";
    if (!extra.value) remoteState.value = null;
  } finally {
    clearTimeout(slow);
  }
}
watch(q, () => { clearTimeout(timer); timer = setTimeout(() => { void runSearch(); }, 180); });
watch(scope, () => { void runSearch(); });

async function choose(it: Item): Promise<void> {
  if (it.kind === "recent") { q.value = it.title; input.value?.focus(); return; }
  rememberSearch(q.value);
  if (it.href) return; // a plain link: the browser follows it
  emit("close");
  // Tapping a result for the place already open (the same card again) is no navigation: bring it into view here.
  if (it.to && router.resolve(it.to).fullPath === router.currentRoute.value.fullPath && router.currentRoute.value.hash) scrollToId(decodeURIComponent(router.currentRoute.value.hash.slice(1)));
  else if (it.to) await router.push(it.to);
  else await it.run?.();
}
function enter(): void {
  rememberSearch(q.value);
  const first = shown.value[0];
  if (first) {
    if (first.href) location.href = first.href;
    else void choose(first);
  }
}

// Keep the keyboard inside the sheet while it is open; Escape closes it.
function onKey(e: KeyboardEvent): void {
  if (e.key === "Escape") { e.preventDefault(); emit("close"); return; }
  if (e.key !== "Tab" || !box.value) return;
  const f = [...box.value.querySelectorAll<HTMLElement>("input, button, a[href]")].filter((n) => n.offsetParent !== null);
  const first = f[0], last = f[f.length - 1];
  if (!first || !last) return;
  if (e.shiftKey && document.activeElement === first) { e.preventDefault(); last.focus(); }
  else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first.focus(); }
}
onMounted(async () => {
  document.body.classList.add("sheet-open");
  await nextTick();
  input.value?.focus();
  if (text.value) void runSearch();
});
onUnmounted(() => {
  clearTimeout(timer);
  seq++;
  document.body.classList.remove("sheet-open");
  if (opener?.isConnected) opener.focus();
});
</script>

<template>
  <div class="search" role="dialog" aria-modal="true" aria-labelledby="search-label" @keydown="onKey" @click.self="emit('close')">
    <div ref="box" class="searchbox">
      <div class="searchtop">
        <label class="searchfield" for="search-q">
          <span id="search-label" class="sr-only">Search</span><Icon name="search" />
          <input id="search-q" ref="input" v-model="q" type="search" autocomplete="off" enterkeyhint="search" placeholder="Try “people worried about water”" @keydown.enter.prevent="enter">
        </label>
        <button class="link" type="button" @click="emit('close')">Close</button>
      </div>
      <div class="pills scopes" role="group" aria-label="Search in">
        <button v-for="s in SCOPES" :key="s.id" type="button" :aria-pressed="scope === s.id" @click="scope = s.id; input?.focus()">{{ s.label }}</button>
      </div>
      <p class="searchstate" role="status" aria-live="polite">
        <template v-if="state">
          <span v-if="state.icon === 'spin'" class="spin" aria-hidden="true" /><Icon v-else :name="state.icon" />
          <span class="stnow">{{ state.label }}</span><span v-if="state.more" class="stmore">· {{ state.more }}</span>
        </template>
      </p>
      <ul class="results">
        <template v-if="!text">
          <template v-if="recentSearches.length">
            <li class="group">Recently searched</li>
            <li v-for="r in recentSearches" :key="'r' + r">
              <button class="row-card" type="button" @click="choose({ kind: 'recent', icon: 'history', title: r, sub: 'Search again' })">
                <span class="ic"><Icon name="history" /></span><span class="txt"><strong>{{ r }}</strong><span>Search again</span></span><Icon name="chevron" />
              </button>
            </li>
          </template>
          <li class="group">Recent forms</li>
          <li v-for="it in recentForms" :key="'f' + it.title">
            <button class="row-card" type="button" @click="choose(it)">
              <span class="ic"><Icon :name="it.icon" /></span><span class="txt"><strong>{{ it.title }}</strong><span>{{ it.sub }}</span></span><Icon name="chevron" />
            </button>
          </li>
        </template>
        <template v-else>
          <li v-for="it in shown" :key="it.kind + it.title">
            <a v-if="it.href" class="row-card" :href="it.href" @click="rememberSearch(q)">
              <span class="ic" :class="{ gold: it.kind === 'answers' }"><Icon :name="it.icon" /></span><span class="txt"><strong>{{ it.title }}</strong><span>{{ it.sub }}</span></span><Icon name="chevron" />
            </a>
            <button v-else class="row-card" type="button" @click="choose(it)">
              <span class="ic"><Icon :name="it.icon" /></span><span class="txt"><strong>{{ it.title }}</strong><span>{{ it.sub }}</span></span><Icon name="chevron" />
            </button>
          </li>
          <template v-if="searching">
            <li v-for="n in (shown.length ? 1 : 3)" :key="'s' + n" class="skel-row" aria-hidden="true"><span class="skel-lines"><span class="skel skel-w60" /><span class="skel skel-w40" /></span></li>
          </template>
        </template>
      </ul>
      <EmptyState v-if="text && !searching && !shown.length" icon="search" :title="`No matches for “${text}”`"
        body="Try other words or another language, or a question number such as Q7.">
        <button v-if="scope !== 'all'" class="button outline" type="button" @click="scope = 'all'">Search everything</button>
      </EmptyState>
    </div>
  </div>
</template>
