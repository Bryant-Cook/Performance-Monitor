// src/lib/email.ts
// Builds the speed report email. Email apps ignore stylesheets, so this HTML
// uses inline styles and tables: the one place inline styles are allowed.
// Colors match the app's dark theme.

import { format, METRICS, rate, RATING_WORDS, TBT, type MetricDef, type MetricId, type Rating } from "./metrics";
import { rowCells, type Cell } from "./rows";
import type { FieldSummary, LabMetrics } from "./types";

export const APP_URL = "https://speed.morningreadout.com/";

export interface SiteReport {
  url: string;
  field: FieldSummary | null;
  lab: LabMetrics | null;
  /** The lab result from the last report's day, to show what changed. */
  previousLab: LabMetrics | null;
  /** Problems from today's test, shortest first. */
  topProblems: string[];
  error?: string;
}

const C = { bg: "#10141a", surface: "#171d25", line: "#2a3340", text: "#e8ecf1", muted: "#9aa6b4", accent: "#ffa04d", good: "#9fe0b4", warn: "#ffcf7a", poor: "#ff8585" };
const esc = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
// No Roboto: a machine with only an italic Roboto installed shows the whole email in italics.
const font = "font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Helvetica,Arial,sans-serif";
const color = (r: Rating | null) => (r === "good" ? C.good : r === "needs-improvement" ? C.warn : r === "poor" ? C.poor : C.muted);
const mark = (r: Rating | null) => (r === "good" ? "&#10003;" : r === "needs-improvement" ? "!" : r === "poor" ? "&#10005;" : "");
const host = (url: string) => url.replace(/^https?:\/\/(www\.)?/, "").replace(/\/$/, "");
// Gmail turns anything that looks like a web address into a link in its own blue.
// Real links in the accent color keep the email's colors, and open the full report.
const link = (href: string, text: string) => `<a href="${esc(href)}" style="color:${C.accent};text-decoration:underline">${esc(text)}</a>`;
// Leaves any URL inside audit text as a muted link, not Gmail's blue.
const linkify = (text: string, color: string) =>
  esc(text).replace(/https?:\/\/[^\s<>"')]+/g, (u) => `<a href="${u}" style="color:${color};text-decoration:underline">${u}</a>`);
const SHOWN: MetricId[] = ["score", "lcp", "inp", "cls", "a11y"];

/** "Speed 86 (was 91)" when a lab number moved enough to matter. */
export function changes(site: SiteReport): string[] {
  if (!site.lab || !site.previousLab) return [];
  const out: string[] = [];
  const pairs: Array<[MetricDef, keyof LabMetrics]> = [
    [METRICS[0], "score"],
    [METRICS.find((m) => m.id === "lcp")!, "lcp"],
    [TBT, "tbt"],
    [METRICS.find((m) => m.id === "cls")!, "cls"],
    [METRICS.find((m) => m.id === "a11y")!, "a11y"],
  ];
  for (const [def, key] of pairs) {
    const now = site.lab[key];
    const was = site.previousLab[key];
    if (now === null || was === null) continue;
    const moved = def.unit === "score" ? Math.abs(now - was) >= 5 : def.unit === "unitless" ? Math.abs(now - was) >= 0.05 : Math.abs(now - was) >= Math.max(200, was * 0.15);
    if (!moved && rate(def, now) === rate(def, was)) continue;
    const better = def.higherIsBetter ? now > was : now < was;
    out.push(`${def.label} ${better ? "improved" : "got worse"}: ${format(def, now)}, was ${format(def, was)}`);
  }
  return out;
}

function cellHtml(cell: Cell): string {
  const text = cell.value === null ? "–" : `${cell.def.id === "inp" && cell.source === "lab" ? "TBT " : ""}${format(cell.def, cell.value)}`;
  return `<td style="padding:8px 6px;border-bottom:1px solid ${C.line};${font};font-size:14px;color:${color(cell.rating)};white-space:nowrap">${mark(cell.rating)} ${esc(text)}</td>`;
}

export function buildEmail(sites: SiteReport[], frequency: "daily" | "weekly", stopUrl: string, date = new Date(), openUrl = APP_URL) {
  const day = date.toLocaleDateString("en-US", { weekday: "long", month: "long", day: "numeric" });
  const rows = sites.map((s) => ({ site: s, cells: rowCells(s.field, s.lab), moved: changes(s) }));
  const poor = rows.filter((r) => Object.values(r.cells).some((c) => c.rating === "poor")).length;
  const worse = rows.reduce((n, r) => n + r.moved.filter((m) => m.includes("worse")).length, 0);
  const subject = worse
    ? `Speed report: ${worse} ${worse === 1 ? "metric" : "metrics"} got worse`
    : poor
      ? `Speed report: ${poor} ${poor === 1 ? "site has" : "sites have"} a poor metric`
      : "Speed report: no poor metrics";
  const head = `padding:8px 6px;border-bottom:1px solid ${C.line};${font};font-size:12px;color:${C.muted};text-align:left`;
  const table = `<table role="presentation" cellpadding="0" cellspacing="0" width="100%" style="border-collapse:collapse">
<tr><th style="${head}">Site (phone)</th>${SHOWN.map((id) => `<th style="${head}">${METRICS.find((m) => m.id === id)!.label}</th>`).join("")}</tr>
${rows
  .map(
    (r) =>
      `<tr><td style="padding:8px 6px;border-bottom:1px solid ${C.line};${font};font-size:14px;color:${C.text}">${link(openUrl, host(r.site.url))}<br><span style="font-size:12px;color:${C.muted}">${r.site.field ? "Real visitors" : r.site.lab ? "Lab test" : "No data"}</span></td>${SHOWN.map((id) => cellHtml(r.cells[id])).join("")}</tr>`,
  )
  .join("")}</table>`;
  const detail = rows
    .filter((r) => r.moved.length || r.site.topProblems.length || r.site.error)
    .map(
      (r) => `<p style="margin:20px 0 6px;${font};font-size:15px;font-weight:600;color:${C.text}">${link(openUrl, host(r.site.url))}</p>
${r.site.error ? `<p style="margin:0 0 6px;${font};font-size:14px;color:${C.poor}">Lighthouse could not test it: ${linkify(r.site.error, C.poor)}</p>` : ""}
${r.moved.length ? `<ul style="margin:0 0 6px;padding-left:20px;${font};font-size:14px;line-height:1.5;color:${C.text}">${r.moved.map((m) => `<li>${esc(m)}</li>`).join("")}</ul>` : ""}
${r.site.topProblems.length ? `<p style="margin:0;${font};font-size:13px;color:${C.muted}">To fix first: ${linkify(r.site.topProblems.slice(0, 3).join("; "), C.muted)}</p>` : ""}`,
    )
    .join("");
  const html = `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="color-scheme" content="dark"><title>${esc(subject)}</title></head>
<body style="margin:0;padding:0;background:${C.bg}">
<table role="presentation" cellpadding="0" cellspacing="0" width="100%" style="background:${C.bg}"><tr><td align="center" style="padding:24px 12px">
<table role="presentation" cellpadding="0" cellspacing="0" width="100%" style="max-width:680px">
<tr><td style="padding:0 0 16px"><p style="margin:0;${font};font-size:14px;font-weight:700;color:${C.accent}">Morning Readout: speed</p>
<p style="margin:4px 0 0;${font};font-size:24px;font-weight:600;color:${C.text}">${esc(day)}</p></td></tr>
<tr><td style="padding:20px;background:${C.surface};border:1px solid ${C.line};border-radius:8px">
${table}
<p style="margin:12px 0 0;${font};font-size:12px;color:${C.muted}">&#10003; good &nbsp; ! needs improvement &nbsp; &#10005; poor. Real-visitor numbers are the 75th percentile over 28 days. TBT stands in for INP on lab-only sites.</p>
${detail}
<p style="margin:20px 0 0;${font};font-size:14px"><a href="${esc(openUrl)}" style="color:${C.accent}">Open the full report</a></p>
<p style="margin:4px 0 0;${font};font-size:12px;color:${C.muted}">The link opens these sites in any browser you click it from.</p>
</td></tr>
<tr><td style="padding:16px 0 0;${font};font-size:12px;color:${C.muted}">You get this ${frequency === "daily" ? "every morning" : "every Monday"} because this address was saved in the Performance Monitor and confirmed. <a href="${esc(stopUrl)}" style="color:${C.muted}">Stop these emails</a></td></tr>
</table></td></tr></table></body></html>`;
  const text = [
    `Morning Readout: speed, ${day}`,
    "",
    ...rows.map((r) => {
      // The cell's own label: a lab-only site shows TBT in the INP column.
      const cells = SHOWN.map((id) => `${r.cells[id].def.label} ${r.cells[id].value === null ? "-" : format(r.cells[id].def, r.cells[id].value)}${r.cells[id].rating ? ` (${RATING_WORDS[r.cells[id].rating!]})` : ""}`).join(", ");
      return [`${host(r.site.url)}: ${cells}`, ...r.moved.map((m) => `  - ${m}`)].join("\n");
    }),
    "",
    `Open the full report: ${openUrl}`,
    `Stop these emails: ${stopUrl}`,
  ].join("\n");
  return { subject, html, text };
}
