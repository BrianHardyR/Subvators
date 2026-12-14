<script setup lang="ts">
// One chart card. Every card has the same order, so controls never sit among the figures:
//   header - the question, what kind it is, the base (information only)
//   tools  - the view switch and "Clear this filter" (controls only)
//   body   - the chart, pie, table or other view
//   side   - breakdown table, "Other" answers, AI themes (beside the chart on wide screens)
// Views: one-answer questions with 2-8 answers: Bars, Pie, Stacked, Table; several-answer questions:
// Bars, Table; 0-10 ratings: Bars, Groups, Table; other ratings and numbers: Bars, Summary, Table;
// interviews per day: Bars, Running total, Table. Filters live in the Dashboard; every view changes them.
import { computed, nextTick, onMounted, onUnmounted, ref, watch } from "vue";
import { interpolateRgb, line as d3line, quantile, quantize, rgb, scaleBand, scaleLinear, scalePoint } from "d3";
import Icon, { type IconName } from "@/studio/components/Icon.vue";
import { BarChart, PieChart, RowChart, units, type BarChartT, type PieChartT, type RowChartT } from "../charts.js";
import type { Dashboard, Entry, View } from "../engine.js";
import { fitWords, pct, type Key } from "../labels.js";
import { palette, paletteId } from "../palettes.js";
import Crosstab from "./Crosstab.vue";
import OthersList from "./OthersList.vue";

const props = defineProps<{ dash: Dashboard; entry: Entry }>();
const VIEWS: Record<View, { name: string; icon: IconName }> = {
  bars: { name: "Bars", icon: "v-bars" }, pie: { name: "Pie", icon: "v-pie" }, stack: { name: "Stacked", icon: "v-stack" },
  groups: { name: "Groups", icon: "v-groups" }, summary: { name: "Summary", icon: "v-summary" }, total: { name: "Running total", icon: "v-total" }, table: { name: "Table", icon: "v-table" },
};

// ---------- the chosen view, remembered per question on this device ----------
const viewKey = `sv-view-${props.dash.D.form.id}-${props.entry.q ? props.entry.q.id : props.entry.title}`;
function savedView(): View {
  try { const v = localStorage.getItem(viewKey) as View | null; return v && props.entry.views.includes(v) ? v : "bars"; } catch { return "bars"; }
}
const view = ref<View>(savedView());
function pick(v: View): void {
  view.value = v;
  try { localStorage.setItem(viewKey, v); } catch { /* private window */ }
}

// ---------- numbers, following every change ----------
const tick = (): number => props.dash.tick.value;
const filters = computed<Key[]>(() => (tick(), [...props.entry.filters]));
const base = computed(() => (tick(), props.entry.base()));
const groups = computed(() => (tick(), props.entry.group ? [...props.entry.group.all()] : []));
const label = (k: Key): string => props.entry.labels[k] ?? String(k);
const baseText = computed(() => `Base: ${base.value} respondent${base.value === 1 ? "" : "s"}${props.entry.extra ? ` · ${props.entry.extra()}` : ""}`.replace(/ · $/, ""));
const problems = computed(() => (tick(), props.entry.problems));
const isOn = (k: Key): boolean => filters.value.includes(k);
const dimmed = (k: Key): boolean => filters.value.length > 0 && !isOn(k);
const toggle = (k: Key): void => props.dash.toggle(props.entry, k);

// Colours follow the answer, never its rank. Ordered answers (scales, age) get one hue, light to dark.
function colourOf(k: Key): string {
  const P = palette(), order = props.entry.whole?.order ?? [], i = order.indexOf(k);
  if (i < 0) return "#9aa39c";
  if (props.entry.whole?.ordinal) return quantize(interpolateRgb(P.ramp[0], P.ramp[1]), Math.max(2, order.length))[i] ?? P.main;
  return P.cat[i % P.cat.length] ?? P.main;
}
const inkOn = (c: string): string => { const x = rgb(c); return (0.2126 * x.r + 0.7152 * x.g + 0.0722 * x.b) / 255 > 0.55 ? "#111611" : "#fff"; };

// Stacked: one bar split into the answers, adding up to 100% of those who answered.
const stack = computed(() => {
  const m = new Map(groups.value.map((g) => [g.key, g.value]));
  return (props.entry.whole?.order ?? []).map((k) => ({ key: k, value: m.get(k) ?? 0 }));
});
// Groups for 0-10 ratings: 0-6, 7-8, 9-10, and the high share minus the low share.
const answeredValues = computed(() => (tick(), props.entry.numberOf ? props.dash.rowsExcept(props.entry).filter(props.entry.answered).map(props.entry.numberOf) : []));
const scoreGroups = computed(() => {
  const vals = answeredValues.value;
  const defs = [{ name: "0 to 6", keys: [0, 1, 2, 3, 4, 5, 6] }, { name: "7 or 8", keys: [7, 8] }, { name: "9 or 10", keys: [9, 10] }];
  const f = [...filters.value].map(Number).sort((a, b) => a - b);
  const rows = defs.map((g) => {
    const n = vals.filter((v) => g.keys.includes(v)).length;
    return { ...g, n, share: vals.length ? (100 * n) / vals.length : 0, on: f.length === g.keys.length && g.keys.every((k, i) => f[i] === k) };
  });
  const share = (n: number): number => (vals.length ? Math.round((100 * n) / vals.length) : 0);
  return { rows, total: vals.length, net: vals.length ? share(rows[2]?.n ?? 0) - share(rows[0]?.n ?? 0) : 0 };
});
function pickGroup(g: { keys: number[]; on: boolean }): void { props.dash.setFilters(props.entry, g.on ? [] : g.keys); }

// Summary for numbers: the median, the middle half, the range and the average, with a box plot.
const width = ref(320);
const summary = computed(() => {
  const vals = [...answeredValues.value].sort((a, b) => a - b);
  if (!vals.length) return null;
  const st = { n: vals.length, min: vals[0] ?? 0, q1: quantile(vals, 0.25) ?? 0, med: quantile(vals, 0.5) ?? 0, q3: quantile(vals, 0.75) ?? 0, max: vals.at(-1) ?? 0, mean: vals.reduce((s, v) => s + v, 0) / vals.length };
  const w = Math.max(240, width.value), h = 64, pad = 16;
  const x = scaleLinear().domain(st.min === st.max ? [st.min - 1, st.max + 1] : [st.min, st.max]).range([pad, w - pad]);
  const f = (v: number): string => (Number.isInteger(v) ? String(v) : v.toFixed(1));
  return { st, w, h, x, f, ticks: x.ticks(Math.max(2, Math.floor(w / 80))) };
});
// Running total of interviews, day by day (follows every filter except the day filter itself).
const total = computed(() => {
  const days = props.entry.days ?? [];
  if (!days.length) return null;
  tick();
  const per: Record<string, number> = {};
  for (const d of props.dash.rowsExcept(props.entry)) per[d.day] = (per[d.day] ?? 0) + 1;
  let run = 0;
  const pts = days.map((k) => { run += per[k] ?? 0; return { k, n: per[k] ?? 0, total: run }; });
  const w = Math.max(240, width.value), h = 210, m = { t: 12, r: 12, b: 28, l: 40 };
  const x = scalePoint<string>().domain(days).range([m.l, w - m.r]), y = scaleLinear().domain([0, Math.max(1, run)]).nice().range([h - m.b, m.t]);
  const every = Math.max(1, Math.ceil((days.length * 56) / Math.max(1, w - 52)));
  const path = d3line<{ k: string; total: number }>().x((p) => x(p.k) ?? 0).y((p) => y(p.total))(pts) ?? "";
  return { pts, run, w, h, m, x, y, path, xTicks: days.filter((_, i) => i % every === 0), yTicks: y.ticks(4) };
});
// Each view counts from the raw answers; it must come to the same base as the chart.
const viewMismatch = computed(() => {
  const v = view.value;
  const n = v === "stack" ? stack.value.reduce((s, g) => s + g.value, 0) : v === "groups" ? scoreGroups.value.total : v === "summary" ? summary.value?.st.n ?? 0 : v === "total" ? total.value?.run ?? 0 : null;
  return n != null && n !== base.value ? `${VIEWS[v].name} counted ${n}, base is ${base.value}` : "";
});

// ---------- dc.js charts ----------
const body = ref<HTMLElement | null>(null);
const host = ref<HTMLElement | null>(null);
const pieHost = ref<HTMLElement | null>(null);
const pieBox = ref<HTMLElement | null>(null);
let bar: RowChartT | BarChartT | null = null;
let pie: PieChartT | null = null;
const title = (d: { key: Key; value: number }): string => `${label(d.key)}: ${d.value} of ${props.entry.base()} respondents (${pct(d.value, props.entry.base())})`;
const orderOf = (d: { key: Key; value: number }): number => (props.entry.order ? props.entry.order.indexOf(d.key) : -d.value);

function makeBar(el: HTMLElement): void {
  const e = props.entry, group = props.dash.chartGroup;
  if (e.chartType === "row") {
    // Bars are the share of the base on a fixed 0-100% scale, so a bar's length is its %.
    const c = new RowChart(el, group).dimension(e.dim).group(e.group).gap(6).fixedBarHeight(26).labelOffsetX(8)
      .valueAccessor((d) => { const b = e.base(); return b ? (100 * d.value) / b : 0; })
      .x(scaleLinear().domain([0, 100])).elasticX(false)
      .margins({ top: 0, right: 22, bottom: 22, left: 12 }).transitionDuration(200)
      .keyAccessor((d) => d.key).ordering(orderOf)
      // The label fits the card on one line: the answer is shortened at a word, the % always shows; the full
      // answer is in the bar's tooltip and the Table view.
      .label((d) => { const p = pct(d.value, e.base()); const room = Math.floor((el.clientWidth - 46) / 7.6) - p.length - 3; return `${fitWords(label(d.key), Math.max(8, room))}  ·  ${p}`; }).title(title);
    c.xAxis().tickValues([0, 25, 50, 75, 100]).tickFormat((v: number) => `${v}%`);
    bar = c;
  } else {
    const c = new BarChart(el, group).dimension(e.dim).group(e.group)
      .x(scaleBand()).xUnits(units.ordinal).brushOn(false).elasticY(true).barPadding(0.18).outerPadding(0.05)
      .margins({ top: 10, right: 8, bottom: 28, left: 36 }).transitionDuration(200)
      .ordering((d) => (e.days ? String(d.key) : Number(d.key)))
      .title(e.days ? (d) => `${label(d.key)}: ${d.value} interviews` : (d) => `Score ${d.key}: ${d.value} of ${e.base()} (${pct(d.value, e.base())})`);
    c.yAxis().ticks(4);
    if (e.days) c.xAxis().tickFormat((k: string) => label(k));
    bar = c;
  }
}
// Charts join the dashboard after their first render: dc's bar charts can't take a filter before then.
const attached = new Set<object>();
function join(c: RowChartT | BarChartT | PieChartT): void {
  if (attached.has(c)) return;
  attached.add(c);
  props.dash.attach(props.entry, c);
  if (props.entry.filters.length) c.redraw();
}
function makePie(el: HTMLElement): void {
  const e = props.entry, order = e.whole?.order ?? [];
  pie = new PieChart(el, props.dash.chartGroup).dimension(e.dim).group(e.group)
    .colors(colourOf).colorAccessor((d) => d.key).renderLabel(false).transitionDuration(200).title(title)
    .ordering((d) => order.indexOf(d.key));
}
function draw(): void {
  if (view.value === "bars" && bar && host.value) {
    const w = host.value.clientWidth;
    if (!w) return;
    if (props.entry.chartType === "row") (bar as RowChartT).width(w).height(groups.value.length * 32 + 26).x(scaleLinear().domain([0, 100]).range([0, Math.max(0, w - 34)]));
    else bar.width(w).height(210);
    // Thin out date labels so they never overlap: about one per 56px.
    const days = props.entry.days;
    if (days) { const every = Math.max(1, Math.ceil((days.length * 56) / Math.max(1, w - 44))); (bar as BarChartT).xAxis().tickValues(days.filter((_, i) => i % every === 0)); }
    bar.render();
    join(bar);
  }
  if (view.value === "pie" && pieHost.value && pieBox.value) {
    if (!pie) makePie(pieHost.value);
    const pw = pieBox.value.clientWidth, d = Math.max(140, Math.min(240, pw < 520 ? pw : pw * 0.45));
    if (pie) { pie.width(d).height(d).radius(d / 2 - 4).innerRadius(d * 0.28).render(); join(pie); }
  }
}

let ro: ResizeObserver | null = null;
onMounted(() => {
  if (host.value && props.entry.chartType !== "none") makeBar(host.value);
  void nextTick(draw);
  // Redraw only when the width changes: height changes (opening "Examples") would otherwise re-render.
  let lastW = body.value?.clientWidth ?? 0;
  width.value = lastW || 320;
  let t: ReturnType<typeof setTimeout> | undefined;
  ro = new ResizeObserver(() => {
    const w = body.value?.clientWidth ?? 0;
    if (w === lastW) return;
    lastW = w;
    clearTimeout(t);
    t = setTimeout(() => { width.value = w || 320; draw(); }, 120);
  });
  if (body.value) ro.observe(body.value);
});
watch(view, () => { void nextTick(draw); });
watch(paletteId, () => { pie?.redraw(); });
onUnmounted(() => {
  ro?.disconnect();
  for (const c of [bar, pie]) if (c) props.dash.detach(props.entry, c);
});
</script>

<template>
  <article class="card" :class="[entry.tile, { qsec: entry.section === 'questions' }]" :id="entry.q ? `q-${entry.q.id}` : undefined" :data-q="entry.q?.id">
    <header class="cardhead">
      <h3>{{ entry.title }}</h3>
      <p v-if="entry.sub" class="sub">{{ entry.sub }}</p>
      <p class="base">{{ entry.chartType === "none" ? "No answers yet." : baseText }}</p>
      <p v-if="entry.mixedNote" class="note mixedscale">{{ entry.mixedNote }}</p>
      <p v-if="problems.length || viewMismatch" class="checkfail" role="alert">These figures didn't match a recount of the raw answers, so they may be wrong. Reload the page; if this stays, tell the team.</p>
    </header>
    <div class="cardtools" role="group" aria-label="Chart controls">
      <div v-if="entry.views.length > 1" class="viewseg" role="group" aria-label="Show as">
        <button v-for="v in entry.views" :key="v" type="button" :aria-pressed="view === v" :title="VIEWS[v].name" :aria-label="VIEWS[v].name" @click="pick(v)">
          <Icon :name="VIEWS[v].icon" /><span>{{ VIEWS[v].name }}</span>
        </button>
      </div>
      <slot name="tools" />
      <button v-if="filters.length" type="button" class="button outline small reset" @click="dash.setFilters(entry, [])">Clear this filter</button>
    </div>
    <div ref="body" class="cardbody">
      <div v-show="view === 'bars'" ref="host" class="chart" />
      <div v-if="entry.whole" v-show="view === 'pie'" ref="pieBox" class="piebox">
        <div ref="pieHost" class="chart piechart" />
        <ul v-if="view === 'pie'" class="pielegend">
          <li v-for="g in groups" :key="g.key">
            <button type="button" class="pieitem" :class="{ off: dimmed(g.key) }" :aria-pressed="isOn(g.key)" @click="toggle(g.key)">
              <span class="sw" :style="{ background: colourOf(g.key) }" /><span class="pl">{{ label(g.key) }}</span><span class="pv">{{ pct(g.value, base) }}</span><span class="pn">{{ g.value }}</span>
            </button>
          </li>
        </ul>
      </div>
      <div v-if="view === 'stack'" class="viewbox view-stack">
        <div class="stackbar" role="img" :aria-label="stack.map((g) => `${label(g.key)} ${pct(g.value, base)}`).join(', ')">
          <template v-for="g in stack" :key="g.key">
            <button v-if="g.value" type="button" class="stackseg" :class="{ off: dimmed(g.key) }" tabindex="-1" :title="`${label(g.key)}: ${g.value} of ${base} (${pct(g.value, base)})`"
              :style="{ flexBasis: `${base ? (100 * g.value) / base : 0}%`, background: colourOf(g.key), color: inkOn(colourOf(g.key)) }" @click="toggle(g.key)">
              <span v-if="base && (100 * g.value) / base >= 9">{{ pct(g.value, base) }}</span>
            </button>
          </template>
        </div>
        <ul class="pielegend">
          <li v-for="g in stack" :key="g.key">
            <button type="button" class="pieitem" :class="{ off: dimmed(g.key) }" :aria-pressed="isOn(g.key)" @click="toggle(g.key)">
              <span class="sw" :style="{ background: colourOf(g.key) }" /><span class="pl">{{ label(g.key) }}</span><span class="pv">{{ pct(g.value, base) }}</span><span class="pn">{{ g.value }}</span>
            </button>
          </li>
        </ul>
      </div>
      <div v-if="view === 'groups'" class="viewbox view-groups">
        <ul class="grouprows">
          <li v-for="g in scoreGroups.rows" :key="g.name">
            <button type="button" class="grouprow" :aria-pressed="g.on" @click="pickGroup(g)">
              <span class="gname">{{ g.name }}</span><span class="gtrack"><span class="gbar" :style="{ width: `${g.share}%` }" /></span><span class="pv">{{ pct(g.n, scoreGroups.total) }}</span><span class="pn">{{ g.n }}</span>
            </button>
          </li>
        </ul>
        <p class="statline"><strong>{{ scoreGroups.net > 0 ? "+" : "" }}{{ scoreGroups.net }}</strong> = the share who gave 9 or 10 minus the share who gave 0 to 6 (from −100 to +100). Tap a group to filter.</p>
      </div>
      <div v-if="view === 'summary'" class="viewbox view-summary">
        <p v-if="!summary" class="hint">No answers match these filters.</p>
        <template v-else>
          <svg :width="summary.w" :height="summary.h + 22" class="boxplot" role="img"
            :aria-label="`Lowest ${summary.f(summary.st.min)}, middle half ${summary.f(summary.st.q1)} to ${summary.f(summary.st.q3)}, median ${summary.f(summary.st.med)}, highest ${summary.f(summary.st.max)}`">
            <line class="whisker" :x1="summary.x(summary.st.min)" :x2="summary.x(summary.st.max)" :y1="summary.h / 2" :y2="summary.h / 2" />
            <rect class="iqr" :x="summary.x(summary.st.q1)" :width="Math.max(2, summary.x(summary.st.q3) - summary.x(summary.st.q1))" :y="summary.h / 2 - 16" height="32" rx="4" />
            <line class="median" :x1="summary.x(summary.st.med)" :x2="summary.x(summary.st.med)" :y1="summary.h / 2 - 16" :y2="summary.h / 2 + 16" />
            <circle class="mean" :cx="summary.x(summary.st.mean)" :cy="summary.h / 2" r="4"><title>Average {{ summary.f(summary.st.mean) }}</title></circle>
            <g class="axis" :transform="`translate(0,${summary.h + 2})`">
              <line :x1="summary.x.range()[0]" :x2="summary.x.range()[1]" y1="0" y2="0" stroke="currentColor" />
              <g v-for="t in summary.ticks" :key="t" class="tick" :transform="`translate(${summary.x(t)},0)`"><line y2="6" stroke="currentColor" /><text y="9" dy="0.71em" text-anchor="middle" fill="currentColor">{{ t }}</text></g>
            </g>
          </svg>
          <dl class="stats-dl">
            <div><dt>Answers</dt><dd>{{ summary.st.n }}</dd></div>
            <div><dt>Median (middle)</dt><dd>{{ summary.f(summary.st.med) }}</dd></div>
            <div><dt>Middle half</dt><dd>{{ summary.f(summary.st.q1) }} to {{ summary.f(summary.st.q3) }}</dd></div>
            <div><dt>Average</dt><dd>{{ summary.f(summary.st.mean) }}</dd></div>
            <div><dt>Lowest</dt><dd>{{ summary.f(summary.st.min) }}</dd></div>
            <div><dt>Highest</dt><dd>{{ summary.f(summary.st.max) }}</dd></div>
          </dl>
          <p class="hint">The box is the middle half of the answers, the line in it the median, the dot the average.</p>
        </template>
      </div>
      <div v-if="view === 'total' && total" class="viewbox view-total">
        <svg :width="total.w" :height="total.h" class="runtotal" role="img" :aria-label="`${total.run} interviews by ${label(total.pts.at(-1)?.k ?? '')}`">
          <g class="axis" :transform="`translate(0,${total.h - total.m.b})`">
            <line :x1="total.m.l" :x2="total.w - total.m.r" stroke="currentColor" />
            <g v-for="k in total.xTicks" :key="k" class="tick" :transform="`translate(${total.x(k)},0)`"><line y2="6" stroke="currentColor" /><text y="9" dy="0.71em" text-anchor="middle" fill="currentColor">{{ label(k) }}</text></g>
          </g>
          <g class="axis" :transform="`translate(${total.m.l},0)`">
            <line :y1="total.m.t" :y2="total.h - total.m.b" stroke="currentColor" />
            <g v-for="t in total.yTicks" :key="t" class="tick" :transform="`translate(0,${total.y(t)})`"><line x2="-6" stroke="currentColor" /><text x="-9" dy="0.32em" text-anchor="end" fill="currentColor">{{ t }}</text></g>
          </g>
          <path class="runline" :d="total.path" />
          <circle v-for="p in total.pts" :key="p.k" :cx="total.x(p.k)" :cy="total.y(p.total)" r="4"><title>{{ label(p.k) }}: {{ p.total }} so far ({{ p.n }} that day)</title></circle>
        </svg>
      </div>
      <div v-if="view === 'table'" class="viewbox view-table">
        <div class="scroll">
          <table class="plaintable">
            <thead><tr><th>Answer</th><th>Respondents</th><th>%</th></tr></thead>
            <tbody>
              <tr v-for="g in groups" :key="g.key">
                <td><button type="button" class="link" :aria-pressed="isOn(g.key)" @click="toggle(g.key)">{{ label(g.key) }}</button></td>
                <td>{{ g.value }}</td><td>{{ pct(g.value, base) }}</td>
              </tr>
            </tbody>
          </table>
        </div>
      </div>
    </div>
    <div class="cardside">
      <Crosstab v-if="entry.q" :dash="dash" :entry="entry" />
      <slot name="side" />
      <OthersList v-if="entry.others" :dash="dash" :entry="entry" />
    </div>
  </article>
</template>
