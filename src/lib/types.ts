// src/lib/types.ts
import type { FormFactor, MetricId } from "./metrics";

/** One Lighthouse audit that did not pass. */
export interface LabAudit {
  id: string;
  title: string;
  score: number;
  displayValue?: string;
  group?: string;
  items: string[];
}

/** The numbers from one Lighthouse run. Times are in milliseconds. */
export interface LabMetrics {
  score: number | null;
  a11y: number | null;
  lcp: number | null;
  tbt: number | null;
  cls: number | null;
  fcp: number | null;
  ttfb: number | null;
}

export interface LabResult extends LabMetrics {
  /** ISO time of the test. */
  at: string;
  formFactor: FormFactor;
  failing: LabAudit[];
  error?: string;
}

/** One stored point in a site's daily lab history (the Mac runs these each morning). */
export interface LabPoint extends LabMetrics {
  at: string;
  formFactor: FormFactor;
}

/** Real-visitor data for one metric over the last 28 days. */
export interface FieldMetric {
  p75: number;
  /** Shares of visits rated good, needs improvement, and poor. They add up to 1. */
  shares: [number, number, number];
}

export interface FieldSummary {
  /** The origin Google had data for, which can differ by "www." from the one asked for. */
  origin: string;
  formFactor: FormFactor;
  /** Last day of the 28-day window, as YYYY-MM-DD. */
  through: string;
  metrics: Partial<Record<MetricId, FieldMetric>>;
}

/** Weekly real-visitor history: the 75th percentile at the end of each 28-day window. */
export interface FieldHistory {
  origin: string;
  formFactor: FormFactor;
  /** End date of each window, YYYY-MM-DD. */
  dates: string[];
  p75: Partial<Record<MetricId, Array<number | null>>>;
}

export interface Site {
  url: string;
  addedAt: string;
}

export interface EmailSettings {
  email: string;
  frequency: "daily" | "weekly";
  confirmed?: boolean | null;
}
