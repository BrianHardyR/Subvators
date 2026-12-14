// Chart colours. Categorical colours follow the answer in a fixed order (never its rank), and each list
// passed the colour-blind and lightness checks on white. The viewer's choice is kept on this device.
//   cat: answers in fixed order   main/soft/sel: bars, the bar track, picked bars   ramp: ordered answers
import { ref, watchEffect } from "vue";

export type Palette = { name: string; cat: string[]; main: string; soft: string; sel: string; ramp: [string, string] };
export const PALETTES: Record<string, Palette> = {
  brand: { name: "Brand", cat: ["#2f7d4a", "#e0892f", "#2a6fb0", "#d4a72c", "#b0365f", "#33a596", "#6a55d6", "#c94a3d"], main: "#1b4e21", soft: "#cfdfd2", sel: "#701011", ramp: ["#86b894", "#0b3d22"] },
  bright: { name: "Bright", cat: ["#257de0", "#f47230", "#00b894", "#f2a600", "#ee7fac", "#008a17", "#6a4ce2", "#ec4647"], main: "#1f63b4", soft: "#d3e3f7", sel: "#c2410c", ramp: ["#9cc4f0", "#0d3f7a"] },
  ocean: { name: "Ocean", cat: ["#1f5f9e", "#e07b39", "#2a9d8f", "#c9a227", "#8e5ea2", "#d1495b", "#3b86d1", "#6c8d3a"], main: "#1f5f9e", soft: "#cddbea", sel: "#b8323f", ramp: ["#9cc3e6", "#0f3a66"] },
  cvd: { name: "Colour-blind safe", cat: ["#0072b2", "#e69f00", "#009e73", "#cc79a7", "#56b4e9", "#d55e00", "#b8a200", "#6b4c9a"], main: "#0072b2", soft: "#cce3f0", sel: "#d55e00", ramp: ["#a6cfe8", "#08406b"] },
};
const KEY = "sv-palette";
function saved(): string { try { const v = localStorage.getItem(KEY); return v && PALETTES[v] ? v : "brand"; } catch { return "brand"; } }

export const paletteId = ref(saved());
export const palette = (): Palette => PALETTES[paletteId.value] ?? (PALETTES.brand as Palette);

watchEffect(() => {
  try { localStorage.setItem(KEY, paletteId.value); } catch { /* private window */ }
  const P = palette(), r = document.documentElement.style;
  r.setProperty("--viz-main", P.main); r.setProperty("--viz-soft", P.soft); r.setProperty("--viz-sel", P.sel); r.setProperty("--viz-grp", P.cat[2] ?? P.main);
});
