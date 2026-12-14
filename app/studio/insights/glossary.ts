// Standard terms used in the analysis, each with a short definition shown on hover, focus or tap.
// Terms with values (cut-offs, significance levels) can be changed for a form from the same bubble.
import type { AnalysisValues } from "@shared/api/insights.js";
import * as S from "./stats.js";

const num = (x: number): string => String(+(+x).toFixed(4));
const custom = (key: keyof AnalysisValues): boolean => JSON.stringify(S.settings()[key]) !== JSON.stringify(S.defaults()[key]);
const c3 = (xs: number[]): [string, string, string] => [num(xs[0] ?? 0), num(xs[1] ?? 0), num(xs[2] ?? 0)];

const GLOSSARY: Record<string, string | (() => string)> = {
  // Whom a chart counts (Scope.vue).
  "Filters the other charts": "Your pick on this chart filters every other chart. This chart isn't narrowed by its own pick, so every answer stays visible to pick from: it counts the people matching your other filters.",
  "Matching filters": "This chart counts only the people matching every filter in the bar above.",
  "Positive correlation": "As one answer increases, the other tends to increase as well.",
  "Negative correlation": "As one answer increases, the other tends to decrease.",
  "Association": "The answers to one question are distributed differently across the groups of the other. An association has no direction.",
  "Difference between groups": "A number or rating differs between the groups of a question (tested on ranks, not only the mean).",
  "Effect size": () => `How large an association is, separate from how many people answered. Labelled negligible, weak, moderate or strong using ${custom("v") || custom("rho") || custom("eps") ? "the cut-offs set for this form" : "Cohen's cut-offs"} for each measure.`,
  "Spearman's ρ": () => { const [w, m, s] = c3(S.settings().rho); return `Spearman's rank correlation (rho), from −1 to +1. 0 means no monotonic relationship. From ±${w} is weak, ±${m} moderate, ±${s} strong.`; },
  "Cramér's V": () => { const [w, m, s] = c3(S.settings().v); return `Strength of association between two categorical questions, from 0 (none) to 1 (complete). From ${w} is weak, ${m} moderate and ${s} strong when one question has two groups; for bigger tables these are divided by √(smaller side − 1).`; },
  "ε²": () => { const [w, m, s] = c3(S.settings().eps); return `Epsilon-squared: the share of variation in ranks explained by the groups, from 0 to 1. From ${w} is weak, ${m} moderate, ${s} strong.`; },
  "Spearman correlation": "A test of whether two ordered questions or numbers rise or fall together, using ranks.",
  "Chi-square test": "χ² test of independence: tests whether the answers to two categorical questions are unrelated.",
  "Kruskal–Wallis test": "A rank-based (non-parametric) test of whether a number or rating differs between groups.",
  "p": () => `p-value: the probability of a result at least this large if there were truly no association. Below ${num(S.alpha())} is called significant.`,
  "q": () => `q-value: the p-value adjusted for testing many pairs at once (Benjamini–Hochberg false discovery rate). Below ${num(S.alpha())} is called significant.`,
  "Benjamini–Hochberg correction": () => `Adjusts p-values when many tests are run, so that among results called significant only about ${num(S.alpha() * 100)}% are expected to be false positives.`,
  "Significance": () => { const [a, b, c] = c3(S.settings().stars); return `*** below ${c}, very unlikely to be chance. ** below ${b}, unlikely to be chance. * below ${a}, probably not chance. No stars: could be chance.`; },
  "Minimum respondents": () => `A pair of questions is tested only when at least ${S.settings().minN} respondents answered both.`,
  "n": "Number of respondents who answered both questions.",
  "Standardized residual": "The cell where the observed count is furthest above what independence would predict: the combination that stands out most.",
  "Association matrix": "Every pair of questions in a grid. Colour shows the kind of association and its depth the effect size; blank cells are not significant.",
  "Correlation does not imply causation": "An association can come from a third factor or from how people were sampled; it does not show that one answer causes the other.",
  "Crosstab": "A table of one question's answers split by the groups of another.",
  "95% confidence interval": "The range that would contain the true value in 95% of repeated samples. If it crosses 0 (or 1 for an odds ratio), the effect is unclear.",
  "Odds ratio": "How many times the odds of the outcome are multiplied for this answer, compared with the reference answer. 1 means no difference.",
  "Coefficient": "How much higher or lower the outcome is on average for this answer (or for each 1 higher), holding the other questions equal.",
};
export const TEST_TERM: Record<string, string> = { "chi-square": "Chi-square test", Spearman: "Spearman correlation", "Kruskal-Wallis": "Kruskal–Wallis test" };
export const EFFECT_TERM: Record<string, string> = { "Cramér's V": "Cramér's V", "Spearman's rho": "Spearman's ρ", "epsilon-squared": "ε²" };

/** Values a team can change, by term: which setting, and what each box is called. */
export type Editable = { key: keyof AnalysisValues; title: string; boxes: string[] };
const STARS: Editable = { key: "stars", title: "Significance levels", boxes: ["*", "**", "***"] };
export const EDIT: Record<string, Editable> = {
  "Cramér's V": { key: "v", title: "Cramér's V cut-offs (two groups)", boxes: ["Weak", "Moderate", "Strong"] },
  "Spearman's ρ": { key: "rho", title: "Spearman's ρ cut-offs", boxes: ["Weak", "Moderate", "Strong"] },
  "ε²": { key: "eps", title: "Epsilon-squared cut-offs", boxes: ["Weak", "Moderate", "Strong"] },
  "Significance": STARS, "q": STARS, "p": STARS,
  "Minimum respondents": { key: "minN", title: "Minimum respondents per test", boxes: ["Respondents"] },
};
export function defOf(key: string): string { const d = GLOSSARY[key]; return typeof d === "function" ? d() : d ?? ""; }
export { custom, num };
