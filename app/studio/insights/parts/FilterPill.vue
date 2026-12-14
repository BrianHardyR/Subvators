<script setup lang="ts">
// One filter in the filter bar: the question and what it is filtered to, with ✕ to remove it. A question
// filtered to several answers opens a small list to remove them one at a time (on hover where there is one).
import { nextTick, onMounted, onUnmounted, ref } from "vue";

const props = defineProps<{ name: string; value?: string; answers: { label: string; remove: () => void }[] }>();
const emit = defineEmits<{ clear: [] }>();
const open = ref(false);
const up = ref(false);
const left = ref(0);
const root = ref<HTMLElement | null>(null);
const pop = ref<HTMLElement | null>(null);
const body = ref<HTMLElement | null>(null);
const hoverable = typeof matchMedia === "function" && matchMedia("(hover: hover)").matches;
let timer: ReturnType<typeof setTimeout> | undefined;

async function show(): Promise<void> {
  open.value = true; up.value = false; left.value = 0;
  await nextTick();
  const p = pop.value, r = p?.getBoundingClientRect(), me = root.value?.getBoundingClientRect();
  if (!p || !r || !me) return;
  // Keep it inside the screen, and open upwards when the tab bar would cover it.
  const W = document.documentElement.clientWidth;
  if (r.right > W - 12) left.value = Math.max(12 - me.left, W - 12 - r.right);
  const nav = document.querySelector(".tabbar"), limit = innerHeight - (nav && getComputedStyle(nav).position === "fixed" ? nav.getBoundingClientRect().height + 16 : 12);
  if (r.bottom > limit && me.top - r.height - 6 > 8) up.value = true;
}
function hide(focusBody = false): void { open.value = false; pinned = false; if (focusBody) body.value?.focus({ preventScroll: true }); }
// A click keeps the list open (hovering may already have opened it); a second click closes it.
let pinned = false;
function press(): void { if (pinned) hide(true); else { pinned = true; void show(); } }
function enter(): void { if (!hoverable) return; clearTimeout(timer); void show(); }
function leave(): void { if (!hoverable) return; clearTimeout(timer); timer = setTimeout(() => { if (!pinned && !root.value?.contains(document.activeElement)) hide(); }, 180); }
const outside = (e: MouseEvent): void => { if (open.value && !root.value?.contains(e.target as Node)) hide(); };
const esc = (e: KeyboardEvent): void => { if (open.value && e.key === "Escape") hide(true); };
onMounted(() => { document.addEventListener("click", outside); document.addEventListener("keydown", esc); });
onUnmounted(() => { document.removeEventListener("click", outside); document.removeEventListener("keydown", esc); clearTimeout(timer); });
const label = (): string => props.name + (props.value ? `: ${props.value}` : "");
</script>

<template>
  <span ref="root" class="fpill" :class="{ many: answers.length > 1 }" @mouseenter="enter" @mouseleave="leave">
    <button v-if="answers.length > 1" ref="body" type="button" class="fpbody" aria-haspopup="dialog" :aria-expanded="open" :title="name"
      :aria-label="`${label()}. ${answers.length} answers; open to remove one`" @click="press">
      <span class="fpq">{{ name }}</span><span v-if="value" class="fpv">{{ value }}</span>
    </button>
    <span v-else class="fpbody" :title="name"><span class="fpq">{{ name }}</span><span v-if="value" class="fpv">{{ value }}</span></span>
    <button type="button" class="fpx" :aria-label="`Remove filter ${label()}`" @click="emit('clear')"><span aria-hidden="true">✕</span></button>
    <div v-if="answers.length > 1" v-show="open" ref="pop" class="fpop" :class="{ up }" role="dialog" :aria-label="name" :style="{ left: `${left}px` }">
      <p class="fpoph">{{ name }}</p>
      <div class="fptoks">
        <button v-for="a in answers" :key="a.label" type="button" class="fptok" :aria-label="`Remove ${a.label}`" @click="a.remove()"><span>{{ a.label }}</span><span class="fpti" aria-hidden="true">✕</span></button>
      </div>
    </div>
  </span>
</template>
