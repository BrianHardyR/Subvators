import type { Guide } from "./guide.js";

export default {
  id: "members",
  title: "Adding team members",
  when: "Give colleagues their own sign-in to make forms and read results.",
  area: "Team",
  steps: [
    "Open Team › Members and choose Add member.",
    "Type their name and email, and choose Member or Admin. Admins can also manage the team and the setup.",
    "Studio shows a temporary password once. Give it to them in person or by phone, never by email with their address.",
    "They choose their own password when they first sign in. The temporary one stops working after 7 days.",
    "Forgot their password? Open their page and give them a new temporary one. To stop someone signing in, disable them there.",
  ],
} satisfies Guide;
