// src/lib/lighthouse.ts
// Runs Google Lighthouse through the PageSpeed Insights API and keeps only what
// the monitor needs: the scores, the lab metrics, and the audits that failed.
// The browser calls Google directly with a key that only works on this site;
// the Mac runner uses its own key.

import type { FormFactor } from "./metrics";
import type { LabAudit, LabResult } from "./types";

const ENDPOINT = "https://www.googleapis.com/pagespeedonline/v5/runPagespeed";
const MAX_ITEMS = 3;
const MAX_AUDITS = 12;

interface RawAudit {
  id: string;
  title: string;
  score: number | null;
  scoreDisplayMode?: string;
  displayValue?: string;
  numericValue?: number;
  // Most audits hold a table: an array of rows. Lighthouse 13 insights can hold a
  // "list" of tables instead, and checklists hold an object, so the shape varies.
  details?: { items?: unknown };
}

interface RawCategory {
  score: number | null;
  auditRefs: Array<{ id: string; group?: string }>;
}

export interface RawResponse {
  lighthouseResult?: {
    runtimeError?: { message?: string };
    categories?: { performance?: RawCategory; accessibility?: RawCategory };
    audits?: Record<string, RawAudit>;
  };
  error?: { message?: string };
}

const kb = (bytes: unknown) => (typeof bytes === "number" ? `${Math.round(bytes / 1024)} KB` : "");

function itemText(item: Record<string, unknown>): string | null {
  const node = item.node as { snippet?: string } | undefined;
  if (node?.snippet) return node.snippet.length > 160 ? `${node.snippet.slice(0, 157)}...` : node.snippet;
  if (typeof item.url === "string" && /^https?:/.test(item.url)) {
    const size = kb(item.totalBytes);
    const saving = kb(item.wastedBytes);
    const extra = [size, saving && `${saving} could be saved`].filter(Boolean).join(", ");
    return extra ? `${item.url} (${extra})` : item.url;
  }
  return null;
}

/** The rows of an audit's details, whatever shape they come in. */
function rows(items: unknown, depth = 0): Array<Record<string, unknown>> {
  if (depth > 2 || !items || typeof items !== "object") return [];
  const list = Array.isArray(items) ? items : Object.values(items);
  return list.flatMap((item) => {
    if (!item || typeof item !== "object") return [];
    const nested = (item as { items?: unknown }).items;
    return nested !== undefined ? rows(nested, depth + 1) : [item as Record<string, unknown>];
  });
}

/** Audits under 0.9, worst first. Metric audits are left out: the grid already shows them. */
function failing(category: RawCategory | undefined, audits: Record<string, RawAudit>, group?: string): LabAudit[] {
  if (!category) return [];
  const out: LabAudit[] = [];
  for (const ref of category.auditRefs) {
    const audit = audits[ref.id];
    if (!audit || audit.score === null || audit.score >= 0.9 || ref.group === "hidden" || ref.group === "metrics") continue;
    if (!["binary", "numeric", "metricSavings"].includes(audit.scoreDisplayMode ?? "")) continue;
    // The same file can show up more than once (one row per request), so repeats are dropped.
    const items = [...new Set(rows(audit.details?.items).map(itemText).filter((t): t is string => !!t))].slice(0, MAX_ITEMS);
    out.push({ id: audit.id, title: audit.title, score: audit.score, displayValue: audit.displayValue, group: group ?? ref.group, items });
  }
  return out.sort((a, b) => a.score - b.score);
}

const empty = (formFactor: FormFactor, error: string): LabResult => ({
  at: new Date().toISOString(),
  formFactor,
  score: null,
  a11y: null,
  lcp: null,
  tbt: null,
  cls: null,
  fcp: null,
  ttfb: null,
  failing: [],
  error,
});

/** Turn a PageSpeed Insights response into the numbers and problems the monitor shows. */
export function readLighthouse(body: RawResponse, formFactor: FormFactor, at = new Date().toISOString()): LabResult {
  const lh = body.lighthouseResult;
  if (!lh || body.error) return empty(formFactor, body.error?.message ?? "Lighthouse returned no result.");
  if (lh.runtimeError?.message) return empty(formFactor, lh.runtimeError.message);
  const audits = lh.audits ?? {};
  const score = (c?: RawCategory) => (c?.score === null || c?.score === undefined ? null : Math.round(c.score * 100));
  const value = (id: string) => {
    const v = audits[id]?.numericValue;
    return typeof v === "number" && Number.isFinite(v) ? v : null;
  };
  return {
    at,
    formFactor,
    score: score(lh.categories?.performance),
    a11y: score(lh.categories?.accessibility),
    lcp: value("largest-contentful-paint"),
    tbt: value("total-blocking-time"),
    cls: value("cumulative-layout-shift"),
    fcp: value("first-contentful-paint"),
    ttfb: value("server-response-time"),
    failing: [
      ...failing(lh.categories?.performance, audits, "performance"),
      ...failing(lh.categories?.accessibility, audits, "accessibility"),
    ].slice(0, MAX_AUDITS),
  };
}

/** Run Lighthouse on one URL. Takes 15 to 40 seconds. */
export async function runLighthouse(url: string, key: string, formFactor: FormFactor): Promise<LabResult> {
  const query = new URLSearchParams({ url, strategy: formFactor === "phone" ? "mobile" : "desktop", key });
  query.append("category", "performance");
  query.append("category", "accessibility");
  query.set("fields", "lighthouseResult(runtimeError,categories,audits)");
  // A dropped connection gets one more try after a short wait. Tests take 15 to 40 seconds,
  // and long requests fail now and then.
  for (let attempt = 1; attempt <= 2; attempt++) {
    try {
      const res = await fetch(`${ENDPOINT}?${query}`);
      const body = (await res.json()) as RawResponse;
      try {
        return readLighthouse(body, formFactor);
      } catch {
        // A reading bug is not a network problem: say so, and do not retry.
        return empty(formFactor, "Lighthouse finished, but this page could not read the result.");
      }
    } catch {
      if (attempt === 1) await new Promise((r) => setTimeout(r, 4000));
    }
  }
  return empty(formFactor, "Google's PageSpeed service did not answer. Try again in a minute.");
}

