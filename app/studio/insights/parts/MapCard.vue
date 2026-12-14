<script setup lang="ts">
// Where answers were given, rounded to about 100 m. Drag on the map to draw a box: only answers inside
// it are shown everywhere. "Move map" switches the drag back to panning; zoom works in both modes.
import { computed, onMounted, onUnmounted, ref, watch } from "vue";
import L from "leaflet";
import "leaflet/dist/leaflet.css";
import type { Dashboard } from "../engine.js";

const props = defineProps<{ dash: Dashboard }>();
const host = ref<HTMLElement | null>(null);
const selecting = ref(true);
const self = props.dash.D.form.mode !== "interviewer";
const hasArea = computed(() => (props.dash.tick.value, props.dash.area !== null));
const mismatch = ref("");
let map: L.Map | null = null;
let layer: L.LayerGroup | null = null;
let box: L.Rectangle | null = null;
let fitted = false;
let ro: ResizeObserver | null = null;

function drawPoints(): void {
  if (!map || !layer) return;
  layer.clearLayers();
  const pts: L.LatLngTuple[] = [];
  for (const d of props.dash.filtered()) {
    if (d.r.lat == null || d.r.lng == null) continue;
    pts.push([d.r.lat, d.r.lng]);
    L.circleMarker([d.r.lat, d.r.lng], { radius: 6, weight: 2, color: "#ffffff", fillColor: "#1B4E21", fillOpacity: 0.85 }).addTo(layer);
  }
  if (!fitted && pts.length) { map.fitBounds(pts, { padding: [24, 24], maxZoom: 15 }); fitted = true; }
  // The points drawn must match a recount of the raw answers.
  const want = props.dash.rowsExcept(null).filter((d) => d.r.lat != null).length;
  mismatch.value = want === pts.length ? "" : `points ${pts.length}, recount ${want}`;
  if (mismatch.value) console.error("Insights map didn't match a recount:", mismatch.value);
}
function clearArea(): void {
  if (box && map) map.removeLayer(box);
  box = null;
  props.dash.setArea(null);
}
function toggleMode(): void {
  selecting.value = !selecting.value;
  if (map) { if (selecting.value) map.dragging.disable(); else map.dragging.enable(); }
}

onMounted(() => {
  const el = host.value;
  if (!el) return;
  map = L.map(el, { scrollWheelZoom: false, boxZoom: false, dragging: false });
  L.tileLayer("https://tile.openstreetmap.org/{z}/{x}/{y}.png", { maxZoom: 18, attribution: "© OpenStreetMap contributors" }).addTo(map);
  layer = L.layerGroup().addTo(map);
  const a = props.dash.area;
  if (a) box = L.rectangle([[a.s, a.w], [a.n, a.e]], { color: "#701011", weight: 2, fillColor: "#701011", fillOpacity: 0.08, interactive: false }).addTo(map);
  let start: L.LatLng | null = null, startPx: [number, number] = [0, 0], drawn: L.Rectangle | null = null;
  el.addEventListener("pointerdown", (e) => {
    if (!map || !selecting.value || e.button !== 0 || (e.target instanceof Element && e.target.closest(".leaflet-control"))) return;
    start = map.mouseEventToLatLng(e); startPx = [e.clientX, e.clientY];
    drawn = L.rectangle(L.latLngBounds(start, start), { color: "#701011", weight: 2, fillColor: "#701011", fillOpacity: 0.08, interactive: false }).addTo(map);
    el.setPointerCapture(e.pointerId);
    e.preventDefault();
  });
  el.addEventListener("pointermove", (e) => { if (start && drawn && map) drawn.setBounds(L.latLngBounds(start, map.mouseEventToLatLng(e))); });
  const finish = (e: PointerEvent): void => {
    if (!start || !map || !drawn) return;
    const moved = Math.abs(e.clientX - startPx[0]) + Math.abs(e.clientY - startPx[1]) > 8;
    const b = L.latLngBounds(start, map.mouseEventToLatLng(e));
    start = null;
    if (!moved || e.type === "pointercancel") { map.removeLayer(drawn); drawn = null; return; } // a click, not a drag
    if (box) map.removeLayer(box);
    box = drawn; drawn = null;
    props.dash.setArea({ s: b.getSouth(), w: b.getWest(), n: b.getNorth(), e: b.getEast() });
  };
  el.addEventListener("pointerup", finish);
  el.addEventListener("pointercancel", finish);
  drawPoints();
  ro = new ResizeObserver(() => map?.invalidateSize());
  ro.observe(el);
});
onUnmounted(() => { ro?.disconnect(); map?.remove(); map = null; });
watch(() => props.dash.tick.value, () => {
  if (!props.dash.area && box && map) { map.removeLayer(box); box = null; }
  drawPoints();
});
</script>

<template>
  <article class="card t-map">
    <header class="cardhead">
      <h3>{{ self ? "Where answers were given" : "Where interviews took place" }}</h3>
      <p class="sub">{{ self ? "From phones whose owners allowed their location, rounded to about 100 m. Drag across the map to show only the answers in that area." : "Locations rounded to about 100 m. Drag across the map to show only the interviews in that area." }}</p>
      <p v-if="mismatch" class="checkfail" role="alert">These figures didn't match a recount of the raw answers, so they may be wrong. Reload the page; if this stays, tell the team.</p>
    </header>
    <div class="cardtools" role="group" aria-label="Chart controls">
      <button type="button" class="button outline small" :aria-pressed="!selecting" @click="toggleMode">{{ selecting ? "Move map" : "Select an area" }}</button>
      <button v-if="hasArea" type="button" class="button outline small reset" @click="clearArea">Clear this filter</button>
    </div>
    <div class="cardbody"><div ref="host" class="chart map" :class="{ selecting }" /></div>
    <div class="cardside" />
  </article>
</template>
