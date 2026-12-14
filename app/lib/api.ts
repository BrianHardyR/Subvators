// Every request to the site's API goes through here (and from here through TanStack Query).
// Errors carry the server's message and status; refusals (sign in, not allowed, bad input) aren't retried.

/** A failed request: the server's message, its status, and the body it sent (e.g. a form's problems). */
export class ApiError extends Error {
  readonly status: number;
  readonly data: Record<string, unknown>;
  constructor(message: string, status: number, data: Record<string, unknown>) {
    super(message);
    this.status = status;
    this.data = data;
  }
}

/** GET when body is undefined, otherwise POST it as JSON. Resolves with the reply as T.
 *  headers: extra ones, e.g. the phone form's enumerator token. */
export async function request<T>(path: string, body?: unknown, headers: Record<string, string> = {}): Promise<T> {
  let res: Response;
  try {
    res = await fetch(path, body === undefined
      ? { credentials: "same-origin", headers }
      : { method: "POST", credentials: "same-origin", headers: { "content-type": "application/json", ...headers }, body: JSON.stringify(body) });
  } catch {
    throw new ApiError("No connection. Check the signal and try again.", 0, {});
  }
  if (!res.ok) {
    const data = (await res.json().catch(() => ({}))) as Record<string, unknown>;
    throw new ApiError(typeof data.error === "string" ? data.error : "Something went wrong. Try again.", res.status, data);
  }
  // A 2xx that isn't JSON (e.g. a Wi-Fi sign-in page answering instead of the website) is not a reply.
  try {
    return (await res.json()) as T;
  } catch {
    throw new ApiError("No connection. Check the signal and try again.", 0, {});
  }
}

export const getJson = <T>(path: string): Promise<T> => request<T>(path);

/** GET a reply whatever its status (the health check answers 503 with its details). Null when offline. */
export async function getAnyStatus<T>(path: string): Promise<T | null> {
  try {
    const res = await fetch(path, { credentials: "same-origin", cache: "no-store" });
    return (await res.json()) as T;
  } catch {
    return null;
  }
}
/** Download a file reply (e.g. the backup): its contents and the name the server gave it. */
export async function getFile(path: string, fallbackName: string): Promise<{ blob: Blob; name: string }> {
  let res: Response;
  try {
    res = await fetch(path, { credentials: "same-origin", cache: "no-store" });
  } catch {
    throw new ApiError("No connection. Check the signal and try again.", 0, {});
  }
  if (!res.ok) {
    const data = (await res.json().catch(() => ({}))) as Record<string, unknown>;
    throw new ApiError(typeof data.error === "string" ? data.error : `The website answered ${res.status}.`, res.status, data);
  }
  const name = /filename="?([^";]+)"?/.exec(res.headers.get("content-disposition") ?? "")?.[1] ?? fallbackName;
  return { blob: await res.blob(), name };
}

export const postJson = <T>(path: string, body: unknown = {}): Promise<T> => request<T>(path, body);

/** Network trouble and server errors are worth another try; a refusal is not. */
export const worthRetrying = (count: number, err: unknown): boolean =>
  count < 2 && (!(err instanceof ApiError) || err.status === 0 || err.status >= 500);
