// src/lib/metrics.ts
// The measurements the monitor shows, with Google's thresholds. A value at or
// under "good" is good, a value over "poor" is poor, and anything between
// needs improvement. Scores (0-100) work the other way round.

export type Rating = "good" | "needs-improvement" | "poor";
export type MetricId = "score" | "lcp" | "inp" | "cls" | "fcp" | "ttfb" | "a11y";
export type FormFactor = "phone" | "desktop";

export interface MetricDef {
  id: MetricId;
  /** Short column header. */
  label: string;
  /** Full name for screen readers and the detail view. */
  name: string;
  /** What the number means, in one plain sentence. */
  about: string;
  good: number;
  poor: number;
  /** Scores are better when higher. */
  higherIsBetter?: boolean;
  unit: "ms" | "score" | "unitless";
}

export const METRICS: MetricDef[] = [
  { id: "score", label: "Speed", name: "Lighthouse speed score", about: "Google's 0 to 100 grade for how fast the page loads on a test device.", good: 90, poor: 50, higherIsBetter: true, unit: "score" },
  { id: "lcp", label: "LCP", name: "Largest Contentful Paint", about: "How long until the biggest text block or image shows.", good: 2500, poor: 4000, unit: "ms" },
  { id: "inp", label: "INP", name: "Interaction to Next Paint", about: "How long the page takes to respond to a tap, click, or key press.", good: 200, poor: 500, unit: "ms" },
  { id: "cls", label: "CLS", name: "Cumulative Layout Shift", about: "How much the page jumps around while it loads. Lower is steadier.", good: 0.1, poor: 0.25, unit: "unitless" },
  { id: "fcp", label: "FCP", name: "First Contentful Paint", about: "How long until anything shows on the screen.", good: 1800, poor: 3000, unit: "ms" },
  { id: "ttfb", label: "TTFB", name: "Time to First Byte", about: "How long the server takes to start sending the page.", good: 800, poor: 1800, unit: "ms" },
  { id: "a11y", label: "Access", name: "Lighthouse accessibility score", about: "Google's 0 to 100 grade for automated accessibility checks.", good: 90, poor: 50, higherIsBetter: true, unit: "score" },
];

/** Total Blocking Time: the lab stand-in for INP, because no one taps during a lab test. */
export const TBT: MetricDef = {
  id: "inp",
  label: "TBT",
  name: "Total Blocking Time",
  about: "How long the page was too busy to respond during the lab test. It stands in for INP when there is no real-visitor data.",
  good: 200,
  poor: 600,
  unit: "ms",
};

export const metric = (id: MetricId): MetricDef => METRICS.find((m) => m.id === id)!;

export function rate(def: MetricDef, value: number | null | undefined): Rating | null {
  if (value === null || value === undefined || Number.isNaN(value)) return null;
  if (def.higherIsBetter) return value >= def.good ? "good" : value < def.poor ? "poor" : "needs-improvement";
  return value <= def.good ? "good" : value > def.poor ? "poor" : "needs-improvement";
}

export const RATING_WORDS: Record<Rating, string> = { good: "Good", "needs-improvement": "Needs improvement", poor: "Poor" };

/** 2,718 ms -> "2.7 s"; 270 ms -> "270 ms"; 0.0032 -> "0.00"; 86 -> "86". */
export function format(def: MetricDef, value: number | null | undefined): string {
  if (value === null || value === undefined || Number.isNaN(value)) return "No data";
  if (def.unit === "score") return String(Math.round(value));
  if (def.unit === "unitless") return value.toFixed(2);
  if (value >= 1000) return `${(value / 1000).toFixed(1)} s`;
  return `${Math.round(value)} ms`;
}
