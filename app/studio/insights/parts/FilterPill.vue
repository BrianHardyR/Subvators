<script setup lang="ts">
// One filter in the filter bar: the question and what it is filtered to, with ✕ to remove it. A question
// filtered to several answers opens a small list to remove them one at a time (on hover where there is one).
// The list is placed on the page itself (Teleport), so the bar's sideways-scrolling row can't clip it.
import { nextTick, onMounted, onUnmounted, ref } from "vue";

const props = defineProps<{ name: string; value?: string; answers: { label: string; remove: () => void }[] }>();
const emit = defineEmits<{ clear: [] }>();
const open = ref(false);
const up = ref(false);
const at = ref({ top: 0, left: 0 });
const root = ref<HTMLElement | null>(null);
const pop = ref<HTMLElement | null>(null);
const body = ref<HTMLElement | null>(null);
const hoverable = typeof matchMedia === "function" && matchMedia("(hover: hover)").matches;
let timer: ReturnType<typeof setTimeout> | undefined;

async function show(): Promise<void> {
  open.value = true;
  await nextTick();
  place();
}
// Under the pill, kept inside the screen; upwards when the tab bar would cover it.
function place(): void {
  const p = pop.value, me = root.value?.getBoundingClientRect();
  if (!p || !me) return;
  const W = document.documentElement.clientWidth, w = p.offsetWidth, h = p.offsetHeight;
  const nav = document.querySelector(".tabbar"), limit = innerHeight - (nav && getComputedStyle(nav).position === "fixed" ? nav.getBoundingClientRect().height + 16 : 12);
  up.value = me.bottom + 6 + h > limit && me.top - h - 6 > 8;
  at.value = { top: up.value ? me.top - h - 6 : me.bottom + 6, left: Math.max(12, Math.min(me.left, W - 12 - w)) };
}
function hide(focusBody = false): void { open.value = false; pinned = false; if (focusBody) body.value?.focus({ preventScroll: true }); }
// A click keeps the list open (hovering may already have opened it); a second click closes it.
let pinned = false;
// The list sits at the end of the page, so a tap moves focus into it for the keyboard.
function press(): void { if (pinned) hide(true); else { pinned = true; void show().then(() => pop.value?.querySelector<HTMLElement>(".fptok")?.focus({ preventScroll: true })); } }
function enter(): void { if (!hoverable) return; clearTimeout(timer); void show(); }
const inside = (n: Node | null): boolean => Boolean(n && (root.value?.contains(n) || pop.value?.contains(n)));
function leave(): void { if (!hoverable) return; clearTimeout(timer); timer = setTimeout(() => { if (!pinned && !inside(document.activeElement)) hide(); }, 180); }
const outside = (e: MouseEvent): void => { if (open.value && !inside(e.target as Node)) hide(); };
// The bar's row scrolling, or the page scrolling, moves the pill: close the list rather than leave it behind.
const moved = (e: Event): void => { if (open.value && !pop.value?.contains(e.target as Node)) hide(); };
const esc = (e: KeyboardEvent): void => { if (open.value && e.key === "Escape") hide(true); };
onMounted(() => { document.addEventListener("click", outside); document.addEventListener("keydown", esc); document.addEventListener("scroll", moved, true); });
onUnmounted(() => { document.removeEventListener("click", outside); document.removeEventListener("keydown", esc); document.removeEventListener("scroll", moved, true); clearTimeout(timer); });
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
    <Teleport to="body">
      <div v-if="answers.length > 1" v-show="open" ref="pop" class="fpop" :class="{ up }" role="dialog" :aria-label="name" :style="{ top: `${at.top}px`, left: `${at.left}px` }" @mouseenter="enter" @mouseleave="leave">
        <p class="fpoph">{{ name }}</p>
        <div class="fptoks">
          <button v-for="a in answers" :key="a.label" type="button" class="fptok" :aria-label="`Remove ${a.label}`" @click="a.remove(); nextTick(place)"><span>{{ a.label }}</span><span class="fpti" aria-hidden="true">✕</span></button>
        </div>
      </div>
    </Teleport>
  </span>
</template>
