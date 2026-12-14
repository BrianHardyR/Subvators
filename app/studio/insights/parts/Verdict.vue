<script setup lang="ts">
// Under a breakdown table: whether the difference between the groups is significant, in words.
import * as S from "../stats.js";
import { bareP, effectValue, finding, type Pair } from "../analysis.js";
import { EFFECT_TERM, TEST_TERM } from "../glossary.js";
import Term from "./Term.vue";
defineProps<{ t: Pair | null; multi: boolean }>();
</script>

<template>
  <p v-if="multi" class="verdict">Several answers were allowed, so no single test applies. Compare the percentages.</p>
  <p v-else-if="!t" class="verdict">Too few respondents in these groups to test the difference.</p>
  <p v-else class="verdict" :class="{ sig: t.p < S.alpha() }">
    <strong>{{ t.p < S.alpha() ? `Significant ${S.stars(t.p)}, ` : "Not significant, " }}{{ S.gloss(t.p) }}. </strong>
    <template v-if="t.p < S.alpha()">{{ finding(t) }} </template>
    <Term label="Effect size" />: {{ S.effectLabel(t) }} (<Term :label="EFFECT_TERM[t.effectName] ?? t.effectName" /> {{ effectValue(t).toFixed(2) }}).
    <span class="vdetail"><Term :label="TEST_TERM[t.test] ?? t.test" />, <Term label="p" /> {{ bareP(t.p) }}.</span>
    <template v-if="t.lowExpected"> Some groups are small, so treat this with care.</template>
  </p>
</template>
