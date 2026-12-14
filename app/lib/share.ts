// Share a form link: a QR code to scan from the screen, plus Share, Copy and Save the QR as a picture.
// Used by Studio (team members' links and the Links section) and by enumerators' phones. The QR is
// always dark on white, so phones can read it.
import qrcode from "qrcode-generator";

export type ShareOptions = {
  title?: string;
  url: string;
  /** A line under the link, e.g. who the link counts answers for. */
  note?: string;
  /** Name for the saved picture, without the extension. */
  file?: string;
  /** Printed under the QR in the saved picture. */
  label?: string;
  /** Title given to the phone's share sheet (defaults to title). */
  shareTitle?: string;
};

const CSS = `
.svshare { width: min(420px, calc(100vw - 2 * var(--gutter, 16px))); max-height: calc(100dvh - 2 * var(--gutter, 16px)); overflow: auto; padding: 0; border: 1px solid var(--line); border-radius: 18px; background: var(--paper); color: var(--ink); box-shadow: 0 24px 60px rgba(17, 22, 17, .28); }
.svshare::backdrop { background: rgba(17, 22, 17, .45); }
.svshare .in { display: grid; gap: var(--stack, 12px); padding: var(--card-pad, 22px); } /* Studio's card inset; the phone form keeps 22px */
.svshare h2 { margin: 0; font: 500 1.4rem/1.25 var(--serif); overflow-wrap: anywhere; }
.svshare .qr { justify-self: center; width: min(260px, 100%); aspect-ratio: 1; padding: 12px; background: #fff; border: 1px solid var(--line); border-radius: 12px; }
.svshare .qr svg { display: block; width: 100%; height: 100%; }
.svshare .url { margin: 0; font: 600 16px/1.4 var(--sans); color: var(--burgundy); overflow-wrap: anywhere; user-select: all; }
.svshare .note { margin: 0; font-size: 15px; line-height: 1.45; color: var(--muted); }
.svshare .acts { display: grid; gap: 8px; } /* one column: every action the same width */
.svshare button { min-height: 48px; padding: 10px 14px; border-radius: 12px; border: 1px solid var(--forest); background: var(--white); color: var(--forest); font: 600 16px var(--sans); cursor: pointer; }
.svshare button.main { background: var(--forest); color: var(--white); }
.svshare button.close { border-color: transparent; background: none; }
.svshare button:focus-visible { outline: 3px solid var(--gold); outline-offset: 2px; }`;

function make<K extends keyof HTMLElementTagNameMap>(tag: K, cls?: string | null, text?: string): HTMLElementTagNameMap[K] {
  const n = document.createElement(tag);
  if (cls) n.className = cls;
  if (text !== undefined) n.textContent = text;
  return n;
}

function code(url: string): QRCode {
  const q = qrcode(0, "M");
  q.addData(url);
  q.make();
  return q;
}

/** The QR as an SVG string: one path for all the dark squares, with the standard quiet zone of 4 modules. */
export function qrSvg(url: string): string {
  const q = code(url), n = q.getModuleCount(), m = 4, size = n + m * 2;
  let d = "";
  for (let r = 0; r < n; r++) for (let c = 0; c < n; c++) if (q.isDark(r, c)) d += `M${c + m} ${r + m}h1v1h-1z`;
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${size} ${size}" shape-rendering="crispEdges" role="img" aria-label="QR code for ${url.replace(/[<>&"]/g, "")}"><rect width="100%" height="100%" fill="#fff"/><path d="${d}" fill="#111611"/></svg>`;
}

/** A PNG (for WhatsApp, posters and slides), 10 pixels a module, with an optional title underneath. */
export function qrPng(url: string, title?: string): Promise<Blob | null> {
  const q = code(url), n = q.getModuleCount(), m = 4, s = 10, size = (n + m * 2) * s, label = title ? 64 : 0;
  const cv = document.createElement("canvas");
  cv.width = size;
  cv.height = size + label;
  const g = cv.getContext("2d");
  if (!g) return Promise.resolve(null);
  g.fillStyle = "#fff";
  g.fillRect(0, 0, cv.width, cv.height);
  g.fillStyle = "#111611";
  for (let r = 0; r < n; r++) for (let c = 0; c < n; c++) if (q.isDark(r, c)) g.fillRect((c + m) * s, (r + m) * s, s, s);
  if (title) {
    g.font = "600 24px Figtree, system-ui, sans-serif";
    g.textAlign = "center";
    g.fillText(title.length > 40 ? title.slice(0, 39) + "…" : title, size / 2, size + 36, size - 40);
  }
  return new Promise((resolve) => cv.toBlob(resolve, "image/png"));
}

/** Opens the share dialog; resolves when it is closed. */
export function openShare(o: ShareOptions): Promise<void> {
  if (!document.getElementById("svshare-css")) {
    const st = make("style");
    st.id = "svshare-css";
    st.textContent = CSS;
    document.head.append(st);
  }
  return new Promise((resolve) => {
    const dlg = make("dialog", "svshare");
    dlg.setAttribute("aria-labelledby", "svshare-h");
    const box = make("div", "in");
    const h = make("h2", null, o.title || "Share the form");
    h.id = "svshare-h";
    const qr = make("div", "qr");
    qr.innerHTML = qrSvg(o.url);
    const url = make("p", "url", o.url.replace(/^https?:\/\//, ""));
    box.append(h, qr, url);
    if (o.note) box.append(make("p", "note", o.note));
    const acts = make("div", "acts");
    const feedback = (b: HTMLButtonElement, text: string): void => {
      const old = b.textContent;
      b.textContent = text;
      setTimeout(() => { b.textContent = old; }, 2000);
    };
    const canShare = typeof navigator.share === "function";
    let first: HTMLButtonElement | null = null;
    if (canShare) {
      const share = make("button", "main", "Share…");
      share.type = "button";
      share.addEventListener("click", () => { navigator.share({ title: o.shareTitle || o.title, url: o.url }).catch(() => {}); });
      acts.append(share);
      first = share;
    }
    const copy = make("button", canShare ? null : "main", "Copy link");
    copy.type = "button";
    copy.addEventListener("click", () => {
      (navigator.clipboard ? navigator.clipboard.writeText(o.url) : Promise.reject(new Error("no clipboard"))).then(
        () => feedback(copy, "Copied"),
        () => {
          const sel = window.getSelection(), rg = document.createRange();
          rg.selectNodeContents(url);
          sel?.removeAllRanges();
          sel?.addRange(rg);
          feedback(copy, "Selected: copy it");
        },
      );
    });
    const save = make("button", null, "Save QR image");
    save.type = "button";
    save.addEventListener("click", () => {
      void qrPng(o.url, o.label).then((blob) => {
        if (!blob) return;
        const a = make("a");
        a.href = URL.createObjectURL(blob);
        a.download = `${o.file || "form-link"}-qr.png`;
        document.body.append(a);
        a.click();
        a.remove();
        setTimeout(() => URL.revokeObjectURL(a.href), 5000);
      });
    });
    const close = make("button", "close", "Close");
    close.type = "button";
    close.addEventListener("click", () => dlg.close());
    acts.append(copy, save, close);
    box.append(acts);
    dlg.append(box);
    dlg.addEventListener("close", () => { dlg.remove(); resolve(); });
    dlg.addEventListener("click", (e) => { if (e.target === dlg) dlg.close(); });
    document.body.append(dlg);
    dlg.showModal();
    (first ?? copy).focus();
  });
}
