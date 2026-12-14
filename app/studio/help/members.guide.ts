import type { Guide } from "./guide.js";

export default {
  id: "members",
  title: "Adding team members",
  when: "Give colleagues their own sign-in, and choose what each of them can do.",
  area: "Team",
  steps: [
    "Open Team › Members and choose Add member. Type their name and email, and choose Member or Admin. Admins can do everything, including the team and the setup.",
    "Studio shows a temporary password once. Give it to them in person or by phone, never by email with their address. They choose their own when they first sign in; the temporary one stops working after 7 days.",
    "Members start with Forms, Results and Enumerators. To change that, open their page and switch each part on or off under What they can do. It applies straight away.",
    "Parts someone can't use don't show for them at all: no tab, no section, no button. Members, the privacy notice and backups stay with admins; to give someone those, make them an admin.",
    "Forgot their password? Open their page and give them a new temporary one. To stop someone signing in, disable them there.",
  ],
} satisfies Guide;
