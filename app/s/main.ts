// The phone form (/s/<form-id>): one question per screen, saved on the phone, sent when there is signal.
import { createApp } from "vue";
import { VueQueryPlugin } from "@tanstack/vue-query";
import "./app.css";
import App from "./App.vue";
import { queryClient } from "./outbox.js";

// Keeps the form's files on the phone so it opens without signal (see the service worker in app/build.ts).
if ("serviceWorker" in navigator) navigator.serviceWorker.register("/s/sw.js").catch(() => undefined);
// Asks the browser not to clear this site's storage (where unsent interviews wait) when space runs low.
navigator.storage?.persist?.().catch(() => undefined);

createApp(App).use(VueQueryPlugin, { queryClient }).mount("#app");
