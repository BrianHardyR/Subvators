// The privacy notice at the start of every form, written from the organisation's settings
// (Studio › Team › Privacy notice). Used by the phone form and by Studio's preview, so both say the same.
// English and Kiswahili; other languages use the English text.
import type { PrivacySettings } from "./api/team.js";

type Words = {
  summary: (controller: string) => string;
  more: string;
  who: (controller: string) => string;
  use: string;
  where: string;
  keep: (months: number | null | undefined) => string;
  rights: (contact: string) => string;
};

export type PrivacyNotice = { summary: string; more: string; paragraphs: string[] };

/** "24 months", "2 years", "miezi 6" … */
export function retentionWords(months: number, lang: string): string {
  if (months % 12 === 0) { const y = months / 12; return lang === "sw" ? `miaka ${y}` : `${y} ${y === 1 ? "year" : "years"}`; }
  return lang === "sw" ? `miezi ${months}` : `${months} ${months === 1 ? "month" : "months"}`;
}

const WORDS: Record<"en" | "sw", Words> = {
  en: {
    summary: (c) => `Privacy: your answers are collected by ${c}.`,
    more: "How your answers are used",
    who: (c) => `${c} is responsible for the answers collected with this form (the data controller).`,
    use: "Your answers are used only for this survey and are stored securely in the European Union (Ireland).",
    where: "We also note which link you used and roughly where your answers were sent from: your town, from your phone's network, or your phone's location if you allow it, rounded to about 100 metres.",
    keep: (m) => (m ? `They are kept for ${retentionWords(m, "en")} and then deleted.` : "They are kept until the survey team deletes them."),
    rights: (x) => `You can ask to see, correct or delete your answers, or complain about how they are used, by contacting ${x}.`,
  },
  sw: {
    summary: (c) => `Faragha: majibu yako yanakusanywa na ${c}.`,
    more: "Jinsi majibu yako yanavyotumika",
    who: (c) => `${c} ndio wenye jukumu la majibu yanayokusanywa kwa fomu hii (msimamizi wa data).`,
    use: "Majibu yako yanatumika kwa utafiti huu tu na yanahifadhiwa kwa usalama katika Umoja wa Ulaya (Ireland).",
    where: "Pia tunaandika kiungo ulichotumia na takriban mahali majibu yako yalipotumwa kutoka: mji wako, kutoka mtandao wa simu yako, au mahali simu yako ilipo ukiruhusu, kwa makadirio ya takriban mita 100.",
    keep: (m) => (m ? `Yanahifadhiwa kwa ${retentionWords(m, "sw")} kisha yanafutwa.` : "Yanahifadhiwa hadi timu ya utafiti itakapoyafuta."),
    rights: (x) => `Unaweza kuomba kuona, kusahihisha au kufuta majibu yako, au kulalamika kuhusu jinsi yanavyotumika, kwa kuwasiliana na ${x}.`,
  },
};

/** The notice in a language, or null until the organisation has set it up. */
export function privacyNotice(p: Partial<PrivacySettings> | null | undefined, lang: string): PrivacyNotice | null {
  if (!p || !p.controller) return null;
  const t = lang === "sw" ? WORDS.sw : WORDS.en;
  const paragraphs = [t.who(p.controller), `${t.use} ${t.where} ${t.keep(p.retentionMonths)}`, t.rights(p.contact ?? "")];
  if (p.notice) paragraphs.push(p.notice);
  return { summary: t.summary(p.controller), more: t.more, paragraphs };
}
