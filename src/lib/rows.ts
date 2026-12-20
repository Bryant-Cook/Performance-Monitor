// src/lib/rows.ts
// Picks the number each grid cell shows. Real-visitor data wins when Google
// has it, because it is what people actually get. Lab data fills the gaps.

import { METRICS, TBT, rate, type FormFactor, type MetricDef, type MetricId, type Rating } from "./metrics";
import type { FieldSummary, LabMetrics, LabPoint, LabResult } from "./types";

export interface Cell {
  def: MetricDef;
  value: number | null;
  rating: Rating | null;
  source: "field" | "lab" | null;
}

/** The newest lab numbers for a form factor: a test run in this browser or the Mac's last daily run. */
export function latestLab(points: LabPoint[], run: LabResult | undefined, formFactor: FormFactor): (LabMetrics & { at: string }) | null {
  const stored = points.filter((p) => p.formFactor === formFactor).at(-1) ?? null;
  const fresh = run && run.formFactor === formFactor && !run.error ? run : null;
  if (stored && fresh) return stored.at > fresh.at ? stored : fresh;
  return fresh ?? stored;
}

export function rowCells(field: FieldSummary | null | undefined, lab: LabMetrics | null): Record<MetricId, Cell> {
  const cells = {} as Record<MetricId, Cell>;
  for (const def of METRICS) {
    const fieldValue = field?.metrics[def.id]?.p75;
    if (fieldValue !== undefined) {
      cells[def.id] = { def, value: fieldValue, rating: rate(def, fieldValue), source: "field" };
      continue;
    }
    // Lab tests cannot measure INP, so Total Blocking Time stands in for it.
    const labDef = def.id === "inp" ? TBT : def;
    const key = def.id === "inp" ? "tbt" : (def.id as keyof LabMetrics);
    const labValue = lab ? lab[key] : null;
    cells[def.id] = labValue === null || labValue === undefined ? { def, value: null, rating: null, source: null } : { def: labDef, value: labValue, rating: rate(labDef, labValue), source: "lab" };
  }
  return cells;
}

/** The worst rating in a row, for sorting and the summary line. */
export function worst(cells: Record<MetricId, Cell>): Rating | null {
  const ratings = Object.values(cells).map((c) => c.rating);
  if (ratings.includes("poor")) return "poor";
  if (ratings.includes("needs-improvement")) return "needs-improvement";
  return ratings.includes("good") ? "good" : null;
}
