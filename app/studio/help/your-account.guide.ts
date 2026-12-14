import type { Guide } from "./guide.js";

export default {
  id: "your-account",
  title: "Your account and signing out",
  when: "To change your password, or before you leave Studio open on a shared phone or computer.",
  area: "Team",
  steps: [
    "Open Team › You, or tap your initials at the top of any page.",
    "Change your password: type the current one, then the new one twice. Every other device you were signed in on is signed out.",
    "Sign out when you're done on a shared device. Unsaved form drafts kept on that device are removed too.",
    "Forgot your password? Ask an admin to make you a temporary one under Team › Members.",
  ],
} satisfies Guide;
