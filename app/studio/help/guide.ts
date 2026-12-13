// A how-to guide: written once, shown from "How this works" on its section and listed under Team › Help.
// One file per guide in this folder, named <id>.guide.ts.
export type Guide = {
  /** Its address: /studio/team/help/<id>. */
  id: string;
  title: string;
  /** One sentence: when you'd use it. */
  when: string;
  steps: string[];
  /** Where it is listed under Help. */
  area: "Getting started" | "Forms" | "Insights" | "Team";
};

const modules = import.meta.glob<{ default: Guide }>("./*.guide.ts", { eager: true });
export const GUIDES: Guide[] = Object.values(modules).map((m) => m.default);
export const guideById = (id: string): Guide | undefined => GUIDES.find((g) => g.id === id);
