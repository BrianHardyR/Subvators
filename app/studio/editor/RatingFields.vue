<script setup lang="ts">
// A rating's range: common ones in a menu, or any whole numbers (at most 21 buttons fit on a phone),
// with optional words for each end.
import { computed, ref, useId, watch } from "vue";
import type { Question } from "@shared/form.js";
import TextField from "./TextField.vue";
import { RANGES } from "./constants.js";
import { useEditor } from "./state.js";

const props = defineProps<{ q: Question }>();
const ed = useEditor();
const ids = { range: useId(), from: useId(), to: useId() };

const lo = Number.isInteger(props.q.min) && props.q.min !== undefined ? props.q.min : 0;
const hi = Number.isInteger(props.q.max) && props.q.max !== undefined ? props.q.max : 10;
const custom = ref(!RANGES.some(([a, b]) => a === lo && b === hi));
const from = ref<number | "">(lo);
const to = ref<number | "">(hi);
const error = ref("");
const range = computed(() => (custom.value ? "custom" : `${from.value}-${to.value}`));

function set(a: number, b: number): void {
  if (a === 0 && b === 10) { delete props.q.min; delete props.q.max; } else { props.q.min = a; props.q.max = b; }
  ed.changed();
}
function check(): void {
  const a = from.value, b = to.value;
  let m = "";
  if (a === "" || b === "" || !Number.isInteger(a) || !Number.isInteger(b)) m = "Use whole numbers.";
  else if (a < 0 || b > 100) m = "Use numbers from 0 to 100.";
  else if (b <= a) m = "“To” must be above “From”.";
  else if (b - a > 20) m = "At most 21 numbers fit on a phone screen.";
  error.value = m;
  if (!m && a !== "" && b !== "") set(a, b);
}
// Typing in From / To: whenever either changes while the custom range is open.
watch([from, to], () => { if (custom.value) check(); });
function pick(e: Event): void {
  const v = (e.target as HTMLSelectElement).value;
  if (v === "custom") { custom.value = true; return; }
  const [a = 0, b = 10] = v.split("-").map(Number);
  from.value = a; to.value = b; custom.value = false; error.value = "";
  set(a, b);
}
</script>

<template>
  <div class="rating">
    <template v-if="!ed.other.value">
      <div class="field">
        <label :for="ids.range">Numbers to pick from</label>
        <select :id="ids.range" :value="range" @change="pick">
          <option v-for="[a, b] in RANGES" :key="`${a}-${b}`" :value="`${a}-${b}`">{{ a }} to {{ b }}</option>
          <option value="custom">Other range…</option>
        </select>
      </div>
      <div v-if="custom" class="grid2">
        <div class="field"><label :for="ids.from">From</label><input :id="ids.from" v-model.number="from" type="number" inputmode="numeric" min="0" max="99" step="1"></div>
        <div class="field"><label :for="ids.to">To</label><input :id="ids.to" v-model.number="to" type="number" inputmode="numeric" min="1" max="100" step="1"></div>
      </div>
      <p v-if="error" class="error" role="alert">{{ error }}</p>
    </template>
    <div class="grid2">
      <TextField v-model="q.lowLabel" :label="ed.other.value ? 'Words for the lowest number' : 'Words for the lowest (optional)'" placeholder="e.g. Very poor" />
      <TextField v-model="q.highLabel" :label="ed.other.value ? 'Words for the highest number' : 'Words for the highest (optional)'" placeholder="e.g. Excellent" />
    </div>
  </div>
</template>
