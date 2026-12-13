// Our own confirm / prompt / alert, as modals in the page's style (never the browser's window dialogs).
// body is a string (blank lines start new paragraphs) or a list of paragraphs; list is bullet points
// after it, and note a smaller line after the list.

export type DialogText = string | string[];
export type DialogField = { label?: string; value?: string; placeholder?: string; hint?: string };
type Base = { title?: string; body?: DialogText; list?: string[]; note?: DialogText; ok?: string; cancel?: string | null; danger?: boolean };
export type ConfirmOptions = Base;
export type PromptOptions = Base & { fields: DialogField[]; /** The first field must equal this before OK works. */ match?: string };

let seq = 0;

function make<K extends keyof HTMLElementTagNameMap>(tag: K, cls?: string | null, text?: string): HTMLElementTagNameMap[K] {
  const n = document.createElement(tag);
  if (cls) n.className = cls;
  if (text !== undefined) n.textContent = text;
  return n;
}
const paras = (body: DialogText | undefined): string[] =>
  !body ? [] : (Array.isArray(body) ? body : String(body).split(/\n\s*\n/)).filter(Boolean);

type Result = { ok: false } | { ok: true; values: string[] };

function open(o: Base & { fields?: DialogField[]; match?: string; alertOnly?: boolean }): Promise<Result> {
  return new Promise((resolve) => {
    const id = `svd${++seq}`;
    const d = make("dialog", "svdialog" + (o.danger ? " danger" : ""));
    d.setAttribute("aria-labelledby", `${id}-t`);
    const form = make("form");
    form.method = "dialog";
    form.noValidate = true;
    const title = make("h2", null, o.title || "Are you sure?");
    title.id = `${id}-t`;
    form.append(title);
    const bodyIds: string[] = [];
    paras(o.body).forEach((p, i) => { const e = make("p", null, p); e.id = `${id}-b${i}`; bodyIds.push(e.id); form.append(e); });
    if (bodyIds.length) d.setAttribute("aria-describedby", bodyIds.join(" "));
    if (o.list?.length) { const ul = make("ul"); for (const x of o.list) ul.append(make("li", null, x)); form.append(ul); }
    for (const p of paras(o.note)) form.append(make("p", "hint", p));

    const inputs = (o.fields ?? []).map((f, i) => {
      const lab = make("label", "field");
      const inp = make("input");
      inp.type = "text";
      inp.id = `${id}-f${i}`;
      inp.autocomplete = "off";
      inp.spellcheck = false;
      if (f.value) inp.value = f.value;
      if (f.placeholder) inp.placeholder = f.placeholder;
      lab.htmlFor = inp.id;
      lab.append(make("span", null, f.label ?? ""), inp);
      if (f.hint) lab.append(make("small", "hint", f.hint));
      form.append(lab);
      return inp;
    });

    const row = make("div", "svdialog-actions");
    let cancel: HTMLButtonElement | null = null;
    if (o.cancel !== null && !o.alertOnly) { cancel = make("button", "button outline", o.cancel || "Cancel"); cancel.type = "button"; row.append(cancel); }
    const ok = make("button", "button" + (o.danger ? " danger" : ""), o.ok || (o.alertOnly ? "OK" : "Continue"));
    ok.type = "submit";
    row.append(ok);
    form.append(row);
    d.append(form);

    const first = inputs[0];
    const valid = (): boolean => o.match === undefined || (first !== undefined && first.value.trim() === o.match);
    if (o.match !== undefined && first) { ok.disabled = true; first.addEventListener("input", () => { ok.disabled = !valid(); }); }

    const opener = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    let done = false;
    const finish = (r: Result): void => {
      if (done) return;
      done = true;
      d.close();
      d.remove();
      if (opener?.isConnected) opener.focus();
      resolve(r);
    };
    form.addEventListener("submit", (e) => {
      e.preventDefault();
      if (valid()) finish({ ok: true, values: inputs.map((i) => i.value.trim()) });
    });
    cancel?.addEventListener("click", () => finish({ ok: false }));
    d.addEventListener("cancel", (e) => { e.preventDefault(); finish({ ok: false }); }); // Escape
    d.addEventListener("click", (e) => { if (e.target === d) finish({ ok: false }); }); // the backdrop
    document.body.append(d);
    d.showModal();
    // Start on the typing box; for something destructive, on Cancel, so Enter can't do it by accident.
    (first ?? (o.danger ? cancel : null) ?? ok).focus();
  });
}

/** True when confirmed. */
export const confirmDialog = async (o: ConfirmOptions): Promise<boolean> => (await open(o)).ok;
/** The typed values, or null when cancelled. */
export const promptDialog = async (o: PromptOptions): Promise<string[] | null> => {
  const r = await open(o);
  return r.ok ? r.values : null;
};
export const alertDialog = async (o: string | Omit<ConfirmOptions, "cancel">): Promise<void> => {
  await open({ title: "Something went wrong", ...(typeof o === "string" ? { body: o } : o), alertOnly: true });
};
