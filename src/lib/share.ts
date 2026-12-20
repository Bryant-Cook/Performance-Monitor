// src/lib/share.ts
// The dashboard's view as a link: the sites, the picked site, and phone or
// desktop. A bookmark or the email button opens the same view in any browser.

import type { FormFactor } from "./metrics";

export interface ViewLink {
  /** Site addresses. */
  sites: string[];
  /** The site whose details are open. */
  site: string | null;
  device: FormFactor;
}

/** A site address without "https://" and the closing slash, so links stay short. */
const short = (url: string) => url.replace(/^https:\/\//, "").replace(/\/$/, "");

/** The query string for a view. Phone is the default, so it is left out. */
export function toQuery(v: ViewLink): string {
  const p = new URLSearchParams();
  if (v.sites.length) p.set("sites", v.sites.map(short).join(","));
  if (v.site) p.set("site", short(v.site));
  if (v.device === "desktop") p.set("device", "desktop");
  const q = p.toString();
  return q ? `?${q}` : "";
}

/** Reads a view from a query string. "add" is the older name for "sites". */
export function fromQuery(search: string): ViewLink {
  const p = new URLSearchParams(search);
  const list = (key: string) => (p.get(key) ?? "").split(",").map((s) => s.trim()).filter(Boolean);
  return {
    sites: [...new Set([...list("sites"), ...list("add")])],
    site: p.get("site")?.trim() || null,
    device: p.get("device") === "desktop" ? "desktop" : "phone",
  };
}
