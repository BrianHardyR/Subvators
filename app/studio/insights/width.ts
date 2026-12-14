// A chart's drawing width: the element's width, followed as it resizes (settled for 100 ms first).
import { onMounted, onUnmounted, ref, type Ref } from "vue";

export function useWidth(el: Ref<HTMLElement | null>, fallback = 320): Ref<number> {
  const width = ref(fallback);
  let ro: ResizeObserver | null = null;
  let t: ReturnType<typeof setTimeout> | undefined;
  onMounted(() => {
    width.value = el.value?.clientWidth || fallback;
    ro = new ResizeObserver(() => {
      const w = el.value?.clientWidth ?? 0;
      if (!w || w === width.value) return;
      clearTimeout(t);
      t = setTimeout(() => { width.value = w; }, 100);
    });
    if (el.value) ro.observe(el.value);
  });
  onUnmounted(() => { ro?.disconnect(); clearTimeout(t); });
  return width;
}
