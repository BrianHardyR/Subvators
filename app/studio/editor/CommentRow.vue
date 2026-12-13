<script setup lang="ts">
// A part of the form with its AI comments in the margin (on phones, a strip that opens them).
import { computed, ref } from "vue";
import CommentIcon from "./CommentIcon.vue";
import { useEditor } from "./state.js";
import type { Note } from "./model.js";

/** The question the comments are about, or null for the whole form. */
const props = defineProps<{ qid: string | null }>();
const ed = useEditor();
const opened = ref(false);
const focus = ref(false);
const expanded = ref(new Set<string>());

const target = (n: Note): string | null => (n.question && ed.st.def.questions.some((q) => q.id === n.question) ? n.question : null);
const list = computed(() => ed.st.notes.filter((n) => target(n) === props.qid && (ed.st.showResolved || !n.resolved)));
const first = computed(() => list.value.find((n) => !n.resolved) ?? list.value[0]);
const has = computed(() => list.value.some((n) => !n.resolved));

function toggleMore(key: string): void {
  const s = new Set(expanded.value);
  if (s.has(key)) s.delete(key); else s.add(key);
  expanded.value = s;
}
</script>

<template>
  <div class="crow" :class="{ has, open: opened, focus }">
    <slot />
    <template v-if="list.length && first">
      <button type="button" class="cstrip" :aria-expanded="opened" @click="opened = !opened">
        <CommentIcon />
        <span class="t">{{ opened ? `Hide ${list.length > 1 ? `${list.length} comments` : "comment"}` : first.text }}</span>
        <span class="n">{{ opened || list.length < 2 ? "" : `+${list.length - 1}` }}</span>
      </button>
      <aside class="comments" :aria-label="qid ? `AI comments on ${qid}` : 'AI comments on the form'">
        <div v-for="n in list" :key="n.key" class="ccard" :class="{ resolved: n.resolved }" @mouseenter="focus = true" @mouseleave="focus = false">
          <div class="chead"><CommentIcon /><strong>AI review</strong><span v-if="n.resolved" class="cstate">Resolved</span></div>
          <p class="ctext" :class="{ clamp: n.text.length > 140 && !expanded.has(n.key) }">{{ n.text }}</p>
          <div class="cacts">
            <button v-if="n.text.length > 140" type="button" class="link" @click="toggleMore(n.key)">{{ expanded.has(n.key) ? "Less" : "More" }}</button>
            <button type="button" class="link" :aria-label="`${n.resolved ? 'Reopen' : 'Resolve'} comment: ${n.text.slice(0, 60)}`" @click="n.resolved = !n.resolved">{{ n.resolved ? "Reopen" : "Resolve" }}</button>
          </div>
        </div>
      </aside>
    </template>
  </div>
</template>
