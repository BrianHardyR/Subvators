// Roughly where a request came from, as Vercel's network reports it: country, region and town.
// Only these three are kept, never the connection's address. They come from headers Vercel sets
// on every request (absent locally); a phone's own location, when allowed, is sent separately.
const clean = (v: string | null, max: number): string | null => {
  if (!v) return null;
  let s = String(v);
  try { s = decodeURIComponent(s); } catch { /* keep as sent */ }
  s = s.replace(/[\u0000-\u001f<>]/g, "").trim().slice(0, max);
  return s || null;
};

export type Place = { country: string | null; region: string | null; city: string | null };
export function networkPlace(request: Request): Place {
  const h = request.headers;
  const country = clean(h.get("x-vercel-ip-country"), 2);
  return {
    country: country && /^[A-Z]{2}$/.test(country) ? country : null,
    region: clean(h.get("x-vercel-ip-country-region"), 8),
    city: clean(h.get("x-vercel-ip-city"), 80),
  };
}

// A link's short code: lowercase letters and digits, easy to read out (no 0/o, 1/l/i).
const ALPHABET = "abcdefghjkmnpqrstuvwxyz23456789";
export function linkCode(bytes: Uint8Array): string {
  let s = "";
  for (const b of bytes) s += ALPHABET.charAt(b % ALPHABET.length);
  return s;
}
export const LINK_CODE = /^[a-z0-9]{4,12}$/;
