// Addresses from before the move to Vue (/studio#form/<id> and so on) still work.
export function legacyHash(hash: string): string | null {
  const [what = "", id = ""] = hash.replace(/^#/, "").split("/").map(decodeURIComponent);
  const enc = encodeURIComponent(id);
  switch (what) {
    case "home": return "/";
    case "forms": case "insights": case "team": return `/${what}`;
    case "new": return "/forms/new";
    case "form": return id ? `/forms/${enc}` : "/forms";
    case "edit": return id ? `/forms/${enc}/edit` : "/forms/new";
    case "search": return "/?search";
    default: return null;
  }
}

// Runs before the router is created (it reads the address once, when it starts), so it is imported first.
const old = location.hash ? legacyHash(location.hash) : null;
if (old) history.replaceState(null, "", `/studio${old === "/" ? "" : old}`);
