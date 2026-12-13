import "./legacy-hash.js"; // first: rewrites old /studio#form/<id> addresses before the router reads the address
import { createApp } from "vue";
import { VueQueryPlugin } from "@tanstack/vue-query";
import "../styles/base.css";
import "./studio.css";
import App from "./App.vue";
import { router } from "./router.js";
import { currentUser } from "./session.js";
import { queryClient } from "../lib/query.js";

router.beforeEach(async (to) => {
  if (to.meta.open) return true;
  const me = await currentUser().catch(() => null);
  if (!me) return { name: "sign-in", query: to.fullPath === "/" ? {} : { next: to.fullPath } };
  if (me.mustReset) return { name: "new-password" };
  if (to.meta.admin && me.role !== "admin") return { name: "team" };
  return true;
});

createApp(App).use(router).use(VueQueryPlugin, { queryClient }).mount("#app");
