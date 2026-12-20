/**
 * API client. In local mode the Next.js dev server proxies /api/v1/* to the
 * Python local backend (see next.config.mjs). In AWS mode NEXT_PUBLIC_API_BASE
 * points at API Gateway directly (Cognito JWT attached).
 */
import type { ApiErrorBody } from "./types";

export const API_BASE =
  process.env.NEXT_PUBLIC_API_BASE?.replace(/\/$/, "") || "";
export const PUBLIC_API_BASE =
  process.env.NEXT_PUBLIC_PUBLIC_API_BASE?.replace(/\/$/, "") || API_BASE;

export class ApiError extends Error {
  code: string;
  status: number;
  violations?: { type: string; message: string }[];
  constructor(status: number, body: ApiErrorBody | string) {
    const parsed =
      typeof body === "string"
        ? { error: { code: "HTTP", message: body } }
        : body;
    super(parsed.error?.message || `Request failed (${status})`);
    this.status = status;
    this.code = parsed.error?.code || "HTTP";
    this.violations = parsed.error?.violations;
  }
}

let accessToken: string | null = null;
export function setAccessToken(token: string | null) {
  accessToken = token;
}
export function getAccessToken() {
  return accessToken;
}

async function request<T>(
  path: string,
  init: RequestInit & { idempotencyKey?: string } = {},
  base = API_BASE,
): Promise<T> {
  const headers: Record<string, string> = {
    "Content-Type": "application/json",
    ...(init.headers as Record<string, string>),
  };
  if (accessToken && !path.startsWith("/api/v1/public/")) headers.Authorization = `Bearer ${accessToken}`;
  if (init.idempotencyKey)
    headers["Idempotency-Key"] = init.idempotencyKey;
  const resp = await fetch(`${base}${path}`, { ...init, headers });
  const text = await resp.text();
  let body: unknown = null;
  try {
    body = text ? JSON.parse(text) : null;
  } catch {
    body = text;
  }
  if (!resp.ok) {
    throw new ApiError(resp.status, body as ApiErrorBody);
  }
  return body as T;
}

export const api = {
  async guestDirectory(weddingId:string) {
    const guests = new Map<string,import("./types").Guest>();
    const cursors = new Set<string>();
    let cursor = "";
    do {
      if (cursors.has(cursor)) throw new Error("Guest list changed. Please refresh.");
      cursors.add(cursor);
      const suffix = cursor ? "&cursor="+encodeURIComponent(cursor) : "";
      const page: {guests:import("./types").Guest[];nextCursor?:string} =
        await request(`/api/v1/weddings/${weddingId}/guests?limit=1000${suffix}`, {method:"GET"});
      for (const guest of page.guests) guests.set(guest.guestId,guest);
      cursor = page.nextCursor || "";
    } while (cursor);
    return {guests:Array.from(guests.values()),total:guests.size};
  },
  get: <T>(path: string) => request<T>(path, { method: "GET" }),
  post: <T>(path: string, body?: unknown, idempotencyKey?: string) =>
    request<T>(path, {
      method: "POST",
      body: body === undefined ? undefined : JSON.stringify(body),
      idempotencyKey,
    }),
  patch: <T>(path: string, body?: unknown) =>
    request<T>(path, {
      method: "PATCH",
      body: body === undefined ? undefined : JSON.stringify(body),
    }),
  delete: <T>(path: string) => request<T>(path, { method: "DELETE" }),
  /** public RSVP endpoints hit the public API base (no auth) */
  public: <T>(path: string, init: RequestInit = {}) =>
    request<T>(path, init, PUBLIC_API_BASE),
};
