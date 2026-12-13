// Bundled to /s/share.js for the phone form until it moves to Vue (see app/build.ts).
import { openShare, qrSvg } from "../lib/share.js";

Object.assign(window, { SVShare: { open: openShare, svg: qrSvg } });
