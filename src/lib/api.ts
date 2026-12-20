// src/lib/api.ts
// Calls to this site's Worker. The Worker knows each browser by a random
// cookie, so a browser sees only the sites it added.

import type { EmailSettings, LabAudit, LabPoint, Site } from "./types";
import type { FormFactor } from "./metrics";

const HEADERS = { "X-Requested-With": "performance-monitor" };

export interface Me {
  sites: Site[];
  email: EmailSettings | null;
}

async function call<T>(path: string, init: RequestInit = {}): Promise<T & { error?: string }> {
  try {
    const res = await fetch(path, { ...init, headers: { ...HEADERS, ...(init.body ? { "Content-Type": "application/json" } : {}), ...(init.headers ?? {}) } });
    const body = (await res.json()) as T & { error?: string };
    if (!res.ok && !body.error) return { ...body, error: `The server answered HTTP ${res.status}.` };
    return body;
  } catch {
    return { error: "The monitor's server did not answer. Check your connection and try again." } as T & { error?: string };
  }
}

export const getMe = () => call<Me>("/api/me");
export const addSite = (url: string) => call<Me>("/api/sites", { method: "POST", body: JSON.stringify({ url }) });
export const removeSite = (url: string) => call<Me>(`/api/sites?${new URLSearchParams({ url })}`, { method: "DELETE" });
export const saveEmail = (email: string, frequency: "daily" | "weekly") => call<Me>("/api/email", { method: "POST", body: JSON.stringify({ email, frequency }) });
export const stopEmail = () => call<Me>("/api/email", { method: "DELETE" });
export type StoredAudits = Partial<Record<FormFactor, { at: string; failing: LabAudit[] }>>;
export const getLab = (url: string) => call<{ points: LabPoint[]; audits: StoredAudits }>(`/api/lab?${new URLSearchParams({ url })}`);

/** Accepts what people type: "example.com", "www.example.com/shop", or a full URL. */
export function normalizeUrl(input: string): string {
  const text = input.trim();
  if (!text) return text;
  const withProtocol = /^[a-z][a-z0-9+.-]*:\/\//i.test(text) ? text : `https://${text.replace(/^\/+/, "")}`;
  try {
    const url = new URL(withProtocol);
    url.hash = "";
    return url.href;
  } catch {
    return withProtocol;
  }
}

/** "https://www.example.com/" -> "example.com"; keeps a path when there is one. */
export function siteName(url: string): string {
  try {
    const u = new URL(url);
    const host = u.hostname.replace(/^www\./, "");
    return u.pathname === "/" ? host : `${host}${u.pathname.replace(/\/$/, "")}`;
  } catch {
    return url;
  }
}
