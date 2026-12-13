// Bundled to /insights/studio-parts.js for the Insights page until it moves to Vue (see app/build.ts):
// the confirm dialogs and first-visit tours it shares with Studio.
import { alertDialog, confirmDialog, promptDialog } from "../lib/dialog.js";
import { resetTours, runTour, stopTour, tourRunning, tourSeen } from "../lib/tour.js";

Object.assign(window, {
  SVDialog: { confirm: confirmDialog, prompt: promptDialog, alert: alertDialog },
  SVGuide: { run: runTour, stop: () => stopTour(false), seen: tourSeen, resetAll: resetTours, active: tourRunning },
});
