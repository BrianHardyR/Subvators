<script setup lang="ts">
// The start screen: what the form is, the privacy notice, the language, and the interviews waiting to send.
import { computed, ref } from "vue";
import { privacyNotice } from "@shared/privacy-notice.js";
import { openShare } from "@/lib/share.js";
import { interviewsFor, online, sendAll } from "../outbox.js";
import { keys, recall, remember } from "../device.js";
import { begin, byEnumerator, discardAndBegin, myLinkCode, phone, setLang, signOut, token, tr } from "../phone.js";
import { problemFor, refusedText } from "./words.js";

const form = computed(() => phone.form);
const who = computed(() => token());
const notice = computed(() => privacyNotice(phone.privacy, phone.lang));
const NAMES: Record<string, string> = { en: "English", sw: "Kiswahili", ar: "العربية", fr: "Français", so: "Soomaali", am: "አማርኛ" };
const langName = (l: string): string => form.value?.languageNames[l] || NAMES[l] || l;

// The "how this works" card shows the first time this phone opens any form; "Got it" hides it for good.
const howtoSeen = ref(Boolean(recall(keys.howto)));
const steps = computed(() => byEnumerator()
  ? ["Choose the language, then tap “Start an interview”.", "Read each question aloud and tap the answer given. “Back” fixes a mistake.", "Answers are saved on this phone and sent by themselves when there is signal, so you can keep working offline."]
  : ["It takes a few minutes. Tap an answer, then “Next”.", "“Back” lets you change an answer, and you can stop at any time.", "If you're interrupted, your answers stay on this phone until you come back."]);
function gotIt(): void { remember(keys.howto, 1); howtoSeen.value = true; }

// Interviews waiting to send, and problems waiting can't fix (a refusal, or answers the server rejected).
const mine = computed(() => interviewsFor(phone.formId, Boolean(phone.preview)));
const waiting = computed(() => mine.value.filter((m) => m.status !== "success"));
const sendingNow = computed(() => online.value && waiting.value.some((m) => m.status === "pending" && !m.paused && !m.failures));
const shareProblem = ref("");
const queueMessage = computed(() => {
  const failed = waiting.value.find((m) => m.status === "error");
  if (failed) return problemFor(failed.error, Boolean(phone.preview));
  const rejected = mine.value.filter((m) => m.refused !== null).length;
  return rejected ? refusedText(rejected) : shareProblem.value;
});
const self = computed(() => !byEnumerator());
const waitingWords = computed(() => {
  const n = waiting.value.length;
  return self.value ? (n === 1 ? "answer waiting to send" : "sets of answers waiting to send") : (n === 1 ? "interview waiting to send" : "interviews waiting to send");
});

// Safari can delete a website's saved data after about 7 days without a visit, which could include interviews
// not yet sent. A form added to the home screen keeps its data, so enumerators on iPhone are asked to do that.
const iphoneHint = computed(() => {
  const ios = /iP(hone|ad|od)/.test(navigator.userAgent) || (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);
  const installed = (navigator as Navigator & { standalone?: boolean }).standalone === true || window.matchMedia?.("(display-mode: standalone)").matches;
  return ios && !installed && byEnumerator();
});

// An enumerator on a form for both shows a QR code of their own link (or sends it), so a respondent can answer
// on their own phone; those answers count as shared by the enumerator.
async function shareWithRespondent(): Promise<void> {
  shareProblem.value = "";
  try {
    const code = await myLinkCode();
    openShare({
      title: "Answer on your own phone", url: `${location.origin}/s/${encodeURIComponent(phone.formId)}?l=${code}`,
      note: "Ask them to point their phone's camera at the code, or send them the link. Their answers count as shared by you.",
      file: phone.formId, label: tr(form.value?.title), shareTitle: tr(form.value?.title),
    });
  } catch (e) {
    shareProblem.value = e instanceof Error ? e.message : String(e);
  }
}
</script>

<template>
  <template v-if="form">
    <p v-if="phone.preview" class="note">Test mode: answers are kept apart from real results.</p>
    <h1>{{ tr(form.title) }}</h1>
    <p v-if="form.intro" class="muted">{{ tr(form.intro) }}</p>
    <!-- Who is responsible for the answers, how long they are kept and whom to contact: one line, the full notice a tap away. -->
    <details v-if="notice" class="privacy">
      <summary><span>{{ notice.summary }} </span><span class="more">{{ notice.more }}</span></summary>
      <p v-for="(t, i) in notice.paragraphs" :key="i">{{ t }}</p>
    </details>
    <p v-if="who?.name" class="muted">Enumerator: {{ who.name }}</p>
    <div v-if="form.languages.length > 1">
      <p class="label">Language</p>
      <div class="langs" role="radiogroup">
        <button v-for="l in form.languages" :key="l" type="button" class="choice" role="radio" :aria-checked="l === phone.lang" @click="setLang(l)">
          <span class="mark" /><span>{{ langName(l) }}</span>
        </button>
      </div>
    </div>
    <section v-if="!howtoSeen" class="howto" aria-label="How this works">
      <h2>How this works</h2>
      <ol><li v-for="t in steps" :key="t">{{ t }}</li></ol>
      <button type="button" class="link" @click="gotIt">Got it</button>
    </section>
    <p v-if="phone.keptOld" class="note">The form was updated, so the interview you hadn't finished was saved as incomplete and will be sent with the others.</p>
    <button type="button" class="button" @click="begin">{{ phone.interview ? "Continue the interview" : byEnumerator() ? "Start an interview" : "Start" }}</button>
    <button v-if="phone.interview" type="button" class="link" @click="discardAndBegin">Discard it and start again</button>
    <button v-if="form.mode === 'both' && !phone.preview && !who" type="button" class="link" @click="phone.screen = 'sign-in'">Enumerator? Sign in with your code</button>
    <button v-if="form.mode === 'both' && !phone.preview && who" type="button" class="button outline" @click="shareWithRespondent">Let someone answer on their own phone</button>
    <div v-if="!self || waiting.length" class="queue">
      <div><strong>{{ waiting.length }}</strong><br><span class="muted">{{ waitingWords }}</span></div>
      <button type="button" class="button outline" :disabled="sendingNow || !waiting.length || !online" :aria-busy="sendingNow || undefined" @click="sendAll">
        <template v-if="sendingNow"><span class="spin" aria-hidden="true" /><span>Sending…</span></template>
        <template v-else>Send now</template>
      </button>
    </div>
    <p v-if="queueMessage" class="error" role="alert">{{ queueMessage }}</p>
    <p v-if="iphoneHint" class="note">On iPhone: tap the Share button, then “Add to Home Screen”, and open the form from there. Otherwise Safari may delete interviews that haven't been sent after about a week.</p>
    <button v-if="who?.name" type="button" class="link" @click="signOut">Not {{ who.name }}? Sign out this phone</button>
  </template>
</template>
