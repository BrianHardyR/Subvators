<script setup lang="ts">
// A rating from min to max (0 to 10 on older forms), with the form's own words for the two ends.
import { computed } from "vue";
import type { Question } from "@shared/form.js";
import type { Draft } from "@shared/phone.js";
import { phone, tr } from "../phone.js";

const props = defineProps<{ q: Question; answers: Draft }>();
const emit = defineEmits<{ set: [id: string, value: unknown] }>();

const lo = computed(() => (Number.isInteger(props.q.min) ? props.q.min! : 0));
const hi = computed(() => (Number.isInteger(props.q.max) ? props.q.max! : 10));
const values = computed(() => Array.from({ length: hi.value - lo.value + 1 }, (_, i) => lo.value + i));
const n = computed(() => values.value.length);
// Columns: up to 7 in one row on small phones (6 when more), up to 11 on wider ones.
const cols = computed(() => ({ "--cs": n.value <= 7 ? n.value : 6, "--cl": n.value <= 11 ? n.value : Math.ceil(n.value / 2) }));
const ends = computed(() => {
  let low = tr(props.q.lowLabel), high = tr(props.q.highLabel);
  if (!props.q.lowLabel && !props.q.highLabel && lo.value === 0 && hi.value === 10) {
    low = phone.lang === "sw" ? "Hata kidogo" : "Not at all";
    high = phone.lang === "sw" ? "Sana kabisa" : "Extremely";
  }
  return [`${lo.value}${low ? ` ${low}` : ""}`, `${hi.value}${high ? ` ${high}` : ""}`];
});
</script>

<template>
  <div>
    <div class="scores" role="radiogroup" aria-labelledby="qtext" :style="cols">
      <button v-for="v in values" :key="v" type="button" class="choice" role="radio" :aria-checked="answers[q.id] === v" :aria-label="String(v)" @click="emit('set', q.id, v)">
        <span class="mark" /><span>{{ v }}</span>
      </button>
    </div>
    <div class="ends"><span>{{ ends[0] }}</span><span>{{ ends[1] }}</span></div>
  </div>
</template>
