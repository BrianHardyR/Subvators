// The contact form on the contact page (/contact), with JavaScript. The form works without this (a plain post
// to /api/public/contact, see api/_routes/public/contact.ts); this sends it in place instead, so the visitor
// stays on the page: problems show beside each question and are announced, and the thank-you replaces the
// form. It also notes where the message came from (the page, the campaign in the address and the site before)
// in the form's hidden fields; the button that led here is already in "via", filled by the server from the
// address's ?from=. It asks for a fresh token once someone starts typing, since the page itself may be a
// cached copy made minutes or hours before.
import { CONSENT_MESSAGE, EMAIL_MESSAGE, TYPE_MESSAGE, missingMessage, type EnquiryProblem } from "@shared/enquiries.js";
import { isEmail } from "@shared/web-settings.js";
import type { ContactRefused, ContactSent, ContactToken } from "@shared/api/enquiries.js";
import { ApiError, getJson, postJson } from "@/lib/api.js";

const form = document.querySelector<HTMLFormElement>("[data-contact-form]");
if (form) setUp(form);

function setUp(form: HTMLFormElement): void {
  form.noValidate = true; // our own messages, in our own words and style, instead of the browser's
  const status = form.querySelector<HTMLElement>("[data-contact-status]");
  const button = form.querySelector<HTMLButtonElement>('button[type="submit"]');
  const control = (name: string): HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement | null => {
    const el = form.elements.namedItem(name);
    return el instanceof HTMLInputElement || el instanceof HTMLSelectElement || el instanceof HTMLTextAreaElement ? el : null;
  };
  const setHidden = (name: string, value: string): void => { const el = control(name); if (el) el.value = value; };

  // Where the message came from.
  const params = new URLSearchParams(location.search);
  setHidden("page", location.pathname);
  // Where the visit began (app/site/site.ts keeps it for this tab), unless this page's own address says more.
  let landing: Record<string, string> = {};
  try { landing = JSON.parse(sessionStorage.getItem("sv-landing") ?? "{}") as Record<string, string>; } catch { /* none */ }
  for (const k of ["utm_source", "utm_medium", "utm_campaign"]) {
    const v = params.get(k) || (typeof landing[k] === "string" ? landing[k] : "");
    if (v) setHidden(k, v.slice(0, 100));
  }
  try {
    const from = document.referrer ? new URL(document.referrer) : null;
    if (from && from.host !== location.host) setHidden("ref", from.host);
    else if (typeof landing.ref === "string" && landing.ref) setHidden("ref", landing.ref.slice(0, 120));
  } catch { /* no referrer */ }

  async function freshToken(): Promise<void> {
    try {
      const data = await getJson<ContactToken>("/api/public/contact");
      if (data.token) setHidden("t", data.token);
    } catch { /* keep the page's token */ }
  }
  let asked = false;
  form.addEventListener("focusin", () => { if (!asked) { asked = true; void freshToken(); } });

  const say = (text: string): void => { if (status) status.textContent = text; };
  const labelOf = (el: Element): string => {
    const label = form.querySelector(`label[for="${el.id}"]`);
    return (label?.firstChild?.textContent ?? label?.textContent ?? "").trim();
  };
  function clearProblems(): void {
    say("");
    for (const p of Array.from(form.querySelectorAll(".contact-error"))) p.remove();
    for (const el of Array.from(form.querySelectorAll("[aria-invalid]"))) { el.removeAttribute("aria-invalid"); el.removeAttribute("aria-describedby"); }
  }
  function showProblems(problems: EnquiryProblem[], summary: string): void {
    let first: HTMLElement | null = null;
    for (const p of problems) {
      const el = p.field ? control(p.field) : null;
      if (!el || el.getAttribute("aria-invalid")) continue;
      const msg = document.createElement("p");
      msg.className = "contact-error";
      msg.id = `${el.id}-error`;
      msg.textContent = p.message;
      el.closest(".contact-field")?.append(msg);
      el.setAttribute("aria-invalid", "true");
      el.setAttribute("aria-describedby", msg.id);
      first ??= el;
    }
    const loose = problems.find((p) => !p.field || !control(p.field));
    say(loose ? loose.message : summary);
    (first ?? status)?.focus();
  }
  /** The same checks as the server (shared/enquiries.ts), so most problems show before anything is sent. */
  function check(): EnquiryProblem[] {
    const problems: EnquiryProblem[] = [];
    for (const name of ["name", "organisation", "email", "phone", "type", "message"] as const) {
      const el = control(name);
      if (!el) continue;
      const v = el.value.trim();
      if (!v && el.required) problems.push({ field: name, message: name === "type" ? TYPE_MESSAGE : missingMessage(labelOf(el)) });
      else if (name === "email" && v && !isEmail(v)) problems.push({ field: name, message: EMAIL_MESSAGE });
    }
    const consent = control("consent");
    if (consent instanceof HTMLInputElement && !consent.checked) problems.push({ field: "consent", message: CONSENT_MESSAGE });
    return problems;
  }
  function thank(): void {
    const box = form.closest<HTMLElement>("[data-contact]");
    if (!box) return;
    const done = document.createElement("div");
    done.className = "contact contact-thanks";
    done.id = "contact-thanks";
    done.setAttribute("role", "status");
    done.tabIndex = -1;
    const h = document.createElement("h2");
    h.className = "title contact-title";
    h.textContent = "Message sent";
    const p = document.createElement("p");
    p.textContent = form.dataset.thanks ?? "Thank you.";
    const again = document.createElement("a");
    again.className = "text-link";
    again.href = "/contact";
    again.textContent = "Send another message";
    done.append(h, p, again);
    box.replaceWith(done);
    done.focus();
  }

  let sending = false;
  form.addEventListener("submit", (event) => {
    event.preventDefault();
    if (sending) return;
    clearProblems();
    const problems = check();
    if (problems.length) { showProblems(problems, "Check the questions marked below, then send again."); return; }
    void send();
  });

  async function send(): Promise<void> {
    sending = true;
    const label = button?.textContent ?? "";
    if (button) { button.disabled = true; button.textContent = "Sending..."; }
    try {
      // The same fields as the plain form post, sent as JSON so the answer is JSON too.
      await postJson<ContactSent>(form.action, Object.fromEntries(Array.from(new FormData(form), ([k, v]) => [k, typeof v === "string" ? v : ""])));
      thank();
    } catch (err) {
      if (err instanceof ApiError && err.status) {
        const data = err.data as Partial<ContactRefused>;
        if (data.token) await freshToken();
        showProblems(data.problems ?? [], err.message || "Your message wasn't sent. Try again.");
      } else {
        say("No connection. Check your connection and send again.");
        status?.focus();
      }
    } finally {
      sending = false;
      if (button?.isConnected) { button.disabled = false; button.textContent = label; }
    }
  }
}
