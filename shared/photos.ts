// The website's photos and icons. Originals stay in images/ (the media library, never deployed); the build
// (app/build.ts) turns each into WebP files at /img/<id>-s|m|l.webp, 480, 960 and 1440 pixels wide (never
// wider than the original), plus PNG logos and the link-preview image. Pages refer to them by id.

/** Photo id → original under images/. */
export const PHOTOS = {
  "yaden-dialogue": "events/Yaden East Africa/WhatsApp Image 2026-06-30 at 23.41.47.jpeg",
  "yaden-artwork": "events/Yaden East Africa/WhatsApp Image 2026-06-30 at 23.42.09 (2).jpeg",
  "yaden-workshop": "events/Yaden East Africa/WhatsApp Image 2026-06-30 at 12.05.04 (1).jpeg",
  "yaden-participation": "events/Yaden East Africa/WhatsApp Image 2026-06-30 at 23.41.48 (1).jpeg",
  "yaden-board": "events/Yaden East Africa/WhatsApp Image 2026-06-30 at 23.42.08 (2).jpeg",
  "spills-wellness": "events/Spills of Eden/WhatsApp Image 2026-06-30 at 17.24.02.jpeg",
  "spills-visit": "events/Spills of Eden/WhatsApp Image 2026-06-30 at 23.43.52.jpeg",
  "spills-garden": "events/Spills of Eden/WhatsApp Image 2026-06-30 at 23.43.23 (1).jpeg",
  "carledorian-food": "events/Carledorian/WhatsApp Image 2026-06-29 at 13.02.37.jpeg",
  "carledorian-products": "events/Carledorian/WhatsApp Image 2026-06-29 at 12.59.28.jpeg",
  "carledorian-evidence": "events/Carledorian/WhatsApp Image 2026-06-29 at 12.59.27 (2).jpeg",
  "carledorian-display": "events/Carledorian/WhatsApp Image 2026-06-29 at 12.59.26 (1).jpeg",
  "intarch-drawing": "events/Intarch/workshop-drawing.jpg",
  "intarch-model": "events/Intarch/workshop-model.jpg",
  "intarch-group": "events/Intarch/workshop-group.jpg",
  "founder-lucy-den-teuling": "people/founder/6C9B259F-C09C-4A87-9800-38A95DD831CA.PNG",
} as const;

export type PhotoId = keyof typeof PHOTOS;

/** The widths each photo is made in, by file suffix. */
export const WIDTHS = { s: 480, m: 960, l: 1440 } as const;

/** Square PNG logos made from images/logo.PNG (header, Studio, phone form), by width. */
export const LOGO_WIDTHS = [96, 192, 512] as const;
/** App icons made from images/logo-favicon.PNG (the phone form's install icon), by width. */
export const ICON_WIDTHS = [192, 512] as const;

/** The address of a photo at one size. */
export function photo(id: PhotoId, size: keyof typeof WIDTHS = "m"): string {
  return `/img/${id}-${size}.webp`;
}

/** A srcset listing every size of a photo. */
export function photoSet(id: PhotoId): string {
  return (Object.keys(WIDTHS) as (keyof typeof WIDTHS)[]).map((k) => `${photo(id, k)} ${WIDTHS[k]}w`).join(", ");
}
