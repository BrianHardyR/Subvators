// What the phone says about interviews that couldn't be sent.
import { ApiError } from "@/lib/api.js";

export function problemFor(err: unknown, preview: boolean): string {
  if (err instanceof ApiError && err.status === 401 && !preview) return "Not sent: this phone needs signing in again. Go back to the start screen and enter your code. The interviews stay saved on this phone.";
  return `Not sent: ${err instanceof Error && err.message ? err.message : "the server refused it."} The interviews stay saved on this phone.`;
}

export const refusedText = (n: number): string =>
  `${n === 1 ? "1 interview" : `${n} interviews`} couldn't be accepted by the server. Show this message to your supervisor.`;
