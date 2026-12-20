// src/lib/crux.ts
// Real-visitor data from the Chrome UX Report (CrUX). Google only has data for
// sites with enough Chrome traffic, so "no data" is a normal answer.
// https://developer.chrome.com/docs/crux/api

import type { FormFactor, MetricId } from "./metrics";
import type { FieldHistory, FieldMetric, FieldSummary } from "./types";

const API = "https://chromeuxreport.googleapis.com/v1/records";

/** CrUX metric names for the metrics that have real-visitor data. */
const CRUX_NAMES: Partial<Record<MetricId, string>> = {
  lcp: "largest_contentful_paint",
  inp: "interaction_to_next_paint",
  cls: "cumulative_layout_shift",
  fcp: "first_contentful_paint",
  ttfb: "experimental_time_to_first_byte",
};

const FORM: Record<FormFactor, string> = { phone: "PHONE", desktop: "DESKTOP" };

interface Bin {
  start: number | string;
  end?: number | string;
  density?: number;
}
interface RawMetric {
  histogram?: Bin[];
  percentiles?: { p75: number | string };
  histogramTimeseries?: Array<{ densities: Array<number | string> }>;
  percentilesTimeseries?: { p75s: Array<number | string | null> };
}
interface Day {
  year: number;
  month: number;
  day: number;
}
interface RawRecord {
  record?: {
    key: { origin?: string };
    metrics: Record<string, RawMetric>;
    collectionPeriod?: { lastDate: Day };
    collectionPeriods?: Array<{ lastDate: Day }>;
  };
  error?: { code: number; message: string };
}

const isoDay = (d: Day) => `${d.year}-${String(d.month).padStart(2, "0")}-${String(d.day).padStart(2, "0")}`;
const num = (v: number | string | null | undefined) => (v === null || v === undefined || v === "NaN" ? null : Number(v));

/** "https://www.example.com/shop" -> "https://www.example.com", and the same origin with or without "www.". */
export function originsFor(url: string): string[] {
  const u = new URL(url);
  const other = new URL(u.origin);
  other.hostname = u.hostname.startsWith("www.") ? u.hostname.slice(4) : `www.${u.hostname}`;
  return [u.origin, other.origin];
}

async function post(kind: "queryRecord" | "queryHistoryRecord", key: string, body: object): Promise<RawRecord | null> {
  const res = await fetch(`${API}:${kind}?key=${encodeURIComponent(key)}`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
  if (res.status === 404) return null; // not enough Chrome traffic
  const json = (await res.json()) as RawRecord;
  if (!res.ok) throw new Error(json.error?.message ?? `The Chrome UX Report answered HTTP ${res.status}.`);
  return json;
}

/** Tries the origin, then the same origin with or without "www.". */
async function firstWithData(kind: "queryRecord" | "queryHistoryRecord", url: string, formFactor: FormFactor, key: string, extra: object = {}) {
  for (const origin of originsFor(url)) {
    const record = await post(kind, key, { origin, formFactor: FORM[formFactor], ...extra });
    if (record?.record) return { origin, record: record.record };
  }
  return null;
}

/** The last 28 days of real-visitor data, or null when Google has none. */
export async function fieldSummary(url: string, formFactor: FormFactor, key: string): Promise<FieldSummary | null> {
  const found = await firstWithData("queryRecord", url, formFactor, key);
  if (!found) return null;
  const metrics: FieldSummary["metrics"] = {};
  for (const [id, name] of Object.entries(CRUX_NAMES) as Array<[MetricId, string]>) {
    const raw = found.record.metrics[name];
    const p75 = num(raw?.percentiles?.p75);
    if (!raw || p75 === null) continue;
    const bins = raw.histogram ?? [];
    const shares = [0, 1, 2].map((i) => bins[i]?.density ?? 0) as [number, number, number];
    metrics[id] = { p75, shares } satisfies FieldMetric;
  }
  const last = found.record.collectionPeriod?.lastDate;
  return { origin: found.origin, formFactor, through: last ? isoDay(last) : "", metrics };
}

/** Up to 25 weekly points of real-visitor history, or null when Google has none. */
export async function fieldHistory(url: string, formFactor: FormFactor, key: string): Promise<FieldHistory | null> {
  const found = await firstWithData("queryHistoryRecord", url, formFactor, key, { metrics: Object.values(CRUX_NAMES) });
  if (!found) return null;
  const p75: FieldHistory["p75"] = {};
  for (const [id, name] of Object.entries(CRUX_NAMES) as Array<[MetricId, string]>) {
    const series = found.record.metrics[name]?.percentilesTimeseries?.p75s;
    if (series) p75[id] = series.map(num);
  }
  return { origin: found.origin, formFactor, dates: (found.record.collectionPeriods ?? []).map((p) => isoDay(p.lastDate)), p75 };
}
