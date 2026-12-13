// Bundled to /s/privacy-notice.js for the phone form until it moves to Vue (see app/build.ts).
import { privacyNotice, retentionWords } from "../../shared/privacy-notice.js";

Object.assign(window, { SVPrivacyNotice: privacyNotice, SVPrivacyMonths: retentionWords });
