// tests/monitor.test.ts
import { describe, expect, it } from "vitest";
import { normalizeUrl, siteName } from "@/lib/api";
import { originsFor } from "@/lib/crux";
import { buildEmail, changes } from "@/lib/email";
import { readLighthouse } from "@/lib/lighthouse";
import { format, metric, rate, TBT } from "@/lib/metrics";
import { latestLab, rowCells, worst } from "@/lib/rows";
import type { FieldSummary, LabPoint } from "@/lib/types";

describe("ratings", () => {
  it("uses Google's thresholds, with scores the other way round", () => {
    expect(rate(metric("lcp"), 2500)).toBe("good");
    expect(rate(metric("lcp"), 2501)).toBe("needs-improvement");
    expect(rate(metric("lcp"), 4001)).toBe("poor");
    expect(rate(metric("score"), 90)).toBe("good");
    expect(rate(metric("score"), 49)).toBe("poor");
    expect(rate(metric("cls"), 0.26)).toBe("poor");
    expect(rate(metric("lcp"), null)).toBeNull();
  });
  it("formats milliseconds, seconds, scores, and CLS", () => {
    expect(format(metric("lcp"), 2718)).toBe("2.7 s");
    expect(format(TBT, 270.4)).toBe("270 ms");
    expect(format(metric("cls"), 0.0032)).toBe("0.00");
    expect(format(metric("score"), 86.4)).toBe("86");
  });
});

describe("addresses", () => {
  it("accepts bare domains and names sites briefly", () => {
    expect(normalizeUrl("wrangler.com")).toBe("https://wrangler.com/");
    expect(siteName("https://www.theepicstorm.com/")).toBe("theepicstorm.com");
    expect(siteName("https://eu.wrangler.com/uk-en/home")).toBe("eu.wrangler.com/uk-en/home");
  });
  it("tries the origin with and without www", () => {
    expect(originsFor("https://theepicstorm.com/shop")).toEqual(["https://theepicstorm.com", "https://www.theepicstorm.com"]);
    expect(originsFor("https://www.wrangler.com/")).toEqual(["https://www.wrangler.com", "https://wrangler.com"]);
  });
});

const lab = { score: 64, a11y: 96, lcp: 5200, tbt: 270, cls: 0.01, fcp: 2100, ttfb: 300 };
const field: FieldSummary = { origin: "https://www.example.com", formFactor: "phone", through: "2026-12-18", metrics: { lcp: { p75: 1800, shares: [0.87, 0.08, 0.05] }, inp: { p75: 188, shares: [0.78, 0.19, 0.03] } } };

describe("grid cells", () => {
  it("prefers real-visitor data and fills gaps from the lab, with TBT for INP", () => {
    const cells = rowCells(field, lab);
    expect(cells.lcp).toMatchObject({ value: 1800, source: "field", rating: "good" });
    expect(cells.score).toMatchObject({ value: 64, source: "lab", rating: "needs-improvement" });
    const labOnly = rowCells(null, lab);
    expect(labOnly.inp).toMatchObject({ value: 270, source: "lab", rating: "needs-improvement" });
    expect(labOnly.inp.def.label).toBe("TBT");
    expect(worst(labOnly)).toBe("poor");
    expect(rowCells(null, null).lcp.value).toBeNull();
  });
  it("picks the newest lab result for the device", () => {
    const points: LabPoint[] = [
      { at: "2026-12-19T11:00:00Z", formFactor: "phone", ...lab, score: 50 },
      { at: "2026-12-20T11:00:00Z", formFactor: "desktop", ...lab, score: 99 },
    ];
    expect(latestLab(points, undefined, "phone")?.score).toBe(50);
    const run = { at: "2026-12-20T12:00:00Z", formFactor: "phone" as const, ...lab, score: 70, failing: [] };
    expect(latestLab(points, run, "phone")?.score).toBe(70);
    expect(latestLab(points, { ...run, error: "timeout" }, "phone")?.score).toBe(50);
  });
});

describe("Lighthouse", () => {
  it("reads scores, metrics, and failing audits, and skips metric audits", () => {
    const r = readLighthouse(
      {
        lighthouseResult: {
          categories: {
            performance: { score: 0.64, auditRefs: [{ id: "largest-contentful-paint", group: "metrics" }, { id: "image-delivery-insight", group: "insights" }] },
            accessibility: { score: 0.96, auditRefs: [{ id: "color-contrast" }] },
          },
          audits: {
            "largest-contentful-paint": { id: "largest-contentful-paint", title: "LCP", score: 0.1, scoreDisplayMode: "numeric", numericValue: 5200 },
            "image-delivery-insight": { id: "image-delivery-insight", title: "Improve image delivery", score: 0, scoreDisplayMode: "metricSavings", details: { items: [{ url: "https://cdn.example/hero.jpg", totalBytes: 2048000, wastedBytes: 1024000 }] } },
            "color-contrast": { id: "color-contrast", title: "Contrast", score: 0, scoreDisplayMode: "binary" },
          },
        },
      },
      "phone",
    );
    expect(r).toMatchObject({ score: 64, a11y: 96, lcp: 5200 });
    expect(r.failing.map((a) => a.id)).toEqual(["image-delivery-insight", "color-contrast"]);
    expect(r.failing[0].items[0]).toBe("https://cdn.example/hero.jpg (2000 KB, 1000 KB could be saved)");
    expect(readLighthouse({ error: { message: "Quota" } }, "phone").error).toBe("Quota");
  });
  it("reads Lighthouse 13 insights that nest tables in a list, and checklists", () => {
    const r = readLighthouse(
      {
        lighthouseResult: {
          categories: { performance: { score: 0.4, auditRefs: [{ id: "lcp-discovery-insight" }, { id: "cache-insight" }] } },
          audits: {
            "cache-insight": { id: "cache-insight", title: "Use efficient cache lifetimes", score: 0, scoreDisplayMode: "metricSavings", details: { items: [{ type: "table", items: [{ url: "https://cdn.example/a.js", totalBytes: 4096 }] }] } },
            "lcp-discovery-insight": { id: "lcp-discovery-insight", title: "LCP request discovery", score: 0, scoreDisplayMode: "metricSavings", details: { items: { priorityHinted: { value: false }, eagerlyLoaded: { value: true } } } },
          },
        },
      } as never,
      "phone",
    );
    expect(r.error).toBeUndefined();
    expect(r.failing).toHaveLength(2);
    expect(r.failing.find((a) => a.id === "cache-insight")?.items).toEqual(["https://cdn.example/a.js (4 KB)"]);
  });
});

describe("email", () => {
  it("reports moves that matter and ignores noise", () => {
    const site = { url: "https://example.com/", field: null, lab, previousLab: { ...lab, score: 80, cls: 0.02 }, topProblems: [] };
    expect(changes(site)).toEqual(["Speed got worse: 64, was 80"]);
  });
  it("builds a subject, HTML with a stop link, and plain text", () => {
    const e = buildEmail([{ url: "https://example.com/", field: null, lab, previousLab: null, topProblems: ["Improve image delivery"] }], "weekly", "https://speed.morningreadout.com/stop?b=x&t=y");
    expect(e.subject).toBe("Speed report: 1 site has a poor metric");
    expect(e.html).toContain("Stop these emails");
    expect(e.text).toContain("example.com: Speed 64");
    expect(e.text).toContain("TBT 270 ms");
    expect(e.text).not.toContain("INP");
  });
});
