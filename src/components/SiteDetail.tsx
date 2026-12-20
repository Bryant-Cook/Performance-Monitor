"use client";
// src/components/SiteDetail.tsx
// Everything about the picked site: real-visitor results with their spread,
// trends over time, and the newest lab test with the problems it found.

import type { RefObject } from "react";
import { siteName, type StoredAudits } from "@/lib/api";
import { format, metric, METRICS, rate, RATING_WORDS, TBT, type FormFactor, type MetricDef, type MetricId } from "@/lib/metrics";
import { latestLab } from "@/lib/rows";
import type { FieldHistory, FieldSummary, LabAudit, LabPoint, LabResult } from "@/lib/types";
import RatingIcon from "./RatingIcon";
import TrendChart from "./TrendChart";

interface Props {
  url: string;
  formFactor: FormFactor;
  field: FieldSummary | null | undefined;
  history: FieldHistory | null | undefined;
  points: LabPoint[];
  audits: StoredAudits | undefined;
  run: LabResult | undefined;
  running: boolean;
  onRun: () => void;
  onRemove: () => void;
  headingRef: RefObject<HTMLHeadingElement | null>;
}

const FIELD_ORDER: MetricId[] = ["lcp", "inp", "cls", "fcp", "ttfb"];
const device = (f: FormFactor) => (f === "phone" ? "phones" : "desktops");
const longDate = (iso: string) => new Date(iso.length === 10 ? `${iso}T12:00:00` : iso).toLocaleDateString("en-US", { month: "long", day: "numeric" });
const when = (iso: string) => new Date(iso).toLocaleString("en-US", { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" });
const pct = (n: number) => `${Math.round(n * 100)}%`;

/** A thin bar split into the shares of good, needs-improvement, and poor visits. Widths are SVG attributes. */
function Spread({ shares, def }: { shares: [number, number, number]; def: MetricDef }) {
  const total = shares[0] + shares[1] + shares[2] || 1;
  const parts = shares.map((s) => s / total);
  const gap = 0.5; // viewBox units: a 2px surface gap at typical widths
  // Where each part starts: the sum of the parts before it.
  const starts = parts.map((_, i) => parts.slice(0, i).reduce((sum, v) => sum + v, 0) * 100);
  const label = `${pct(parts[0])} of visits good, ${pct(parts[1])} need improvement, ${pct(parts[2])} poor.`;
  return (
    <div className="spread">
      <svg className="spread__bar" viewBox="0 0 100 4" preserveAspectRatio="none" role="img" aria-label={`${def.name}: ${label}`}>
        {parts.map((p, i) => {
          const w = Math.max(0, p * 100 - (i < 2 && p > 0 ? gap : 0));
          return p > 0 ? <rect key={i} className={`spread__part spread__part--${["good", "needs-improvement", "poor"][i]}`} x={starts[i]} y={0} width={w} height={4} rx={1} /> : null;
        })}
      </svg>
      <p className="spread__legend" aria-hidden="true">
        <span>
          <RatingIcon rating="good" /> {pct(parts[0])} good
        </span>
        <span>
          <RatingIcon rating="needs-improvement" /> {pct(parts[1])} need work
        </span>
        <span>
          <RatingIcon rating="poor" /> {pct(parts[2])} poor
        </span>
      </p>
    </div>
  );
}

function AuditList({ failing }: { failing: LabAudit[] }) {
  if (!failing.length) return <p className="muted">Lighthouse found nothing to fix.</p>;
  return (
    <ul className="audits">
      {failing.map((a) => (
        <li key={`${a.group}-${a.id}`} className="audit">
          <p className="audit__title">
            <span className={`audit__tag audit__tag--${a.group === "accessibility" ? "a11y" : "perf"}`}>{a.group === "accessibility" ? "Accessibility" : "Speed"}</span>
            {a.title}
            {a.displayValue ? <span className="muted"> ({a.displayValue})</span> : null}
          </p>
          {a.items.length > 0 && (
            <ul className="audit__items">
              {a.items.map((item) => (
                <li key={item}>
                  <code>{item}</code>
                </li>
              ))}
            </ul>
          )}
        </li>
      ))}
    </ul>
  );
}

export default function SiteDetail({ url, formFactor, field, history, points, audits, run, running, onRun, onRemove, headingRef }: Props) {
  const lab = latestLab(points, run, formFactor);
  const labPoints = points.filter((p) => p.formFactor === formFactor);
  const fresh = run && run.formFactor === formFactor ? run : undefined;
  const stored = audits?.[formFactor];
  const problems = fresh && !fresh.error && (!stored || fresh.at > stored.at) ? fresh.failing : stored?.failing;
  const fieldMetrics = FIELD_ORDER.filter((id) => field?.metrics[id]);

  return (
    <section className="detail" aria-labelledby="detail-title">
      <div className="detail__head">
        <div>
          <h2 id="detail-title" ref={headingRef} tabIndex={-1}>
            {siteName(url)}
          </h2>
          <p className="detail__url">
            <a href={url} target="_blank" rel="noopener noreferrer">
              {url}
              <span className="visually-hidden"> (opens in a new tab)</span>
            </a>
          </p>
        </div>
        <div className="actions">
          <button type="button" className="button button--primary" onClick={onRun} disabled={running}>
            {running ? "Testing… about 30 seconds" : "Run Lighthouse now"}
          </button>
          <button type="button" className="button button--secondary" onClick={onRemove}>
            Remove site
          </button>
        </div>
      </div>

      <section className="detail__block" aria-labelledby="field-title">
        <h3 id="field-title">Real visitors on {device(formFactor)}</h3>
        {field === undefined ? (
          <p className="muted">Loading Google&apos;s real-visitor data…</p>
        ) : field === null ? (
          <p className="muted">
            Google has no real-visitor data for this site on {device(formFactor)}. It needs more visits from Chrome users first. The lab test below
            measures it on a test device instead.
          </p>
        ) : (
          <>
            <p className="muted">
              The 75th percentile of Chrome visits to {field.origin.replace(/^https?:\/\//, "")} over the 28 days through {longDate(field.through)}: 3
              in 4 visits were this fast or faster.
            </p>
            <ul className="field-list">
              {fieldMetrics.map((id) => {
                const def = metric(id);
                const m = field.metrics[id]!;
                const rating = rate(def, m.p75)!;
                return (
                  <li key={id} className="field-metric">
                    <p className="field-metric__head">
                      <span className="field-metric__name">
                        {def.label}
                        <span className="muted"> {def.name}</span>
                      </span>
                      <span className={`field-metric__value field-metric__value--${rating}`}>
                        <RatingIcon rating={rating} />
                        {format(def, m.p75)}
                        <span className="visually-hidden">, {RATING_WORDS[rating]}</span>
                      </span>
                    </p>
                    <Spread shares={m.shares} def={def} />
                  </li>
                );
              })}
            </ul>
          </>
        )}
      </section>

      <section className="detail__block" aria-labelledby="trend-title">
        <h3 id="trend-title">Trends</h3>
        {history && history.dates.length > 1 ? (
          <div className="trends">
            {FIELD_ORDER.filter((id) => history.p75[id]?.some((v) => v !== null)).map((id) => (
              <TrendChart key={id} def={metric(id)} dates={history.dates} values={history.p75[id]!} caption="Real visitors, weekly" />
            ))}
          </div>
        ) : labPoints.length > 1 ? (
          <div className="trends">
            {(["score", "lcp", "inp", "cls"] as MetricId[]).map((id) => {
              const def = id === "inp" ? TBT : metric(id);
              const key = id === "inp" ? "tbt" : id;
              const values = labPoints.map((p) => p[key as keyof LabPoint] as number | null);
              return <TrendChart key={id} def={def} dates={labPoints.map((p) => p.at)} values={values} caption="Lab test, daily" />;
            })}
          </div>
        ) : (
          <p className="muted">
            {history === undefined
              ? "Loading history…"
              : "Trends show here once there is history. Your Mac tests every site each morning, so the first lab trend appears after two mornings."}
          </p>
        )}
      </section>

      <section className="detail__block" aria-labelledby="lab-title">
        <h3 id="lab-title">Lab test on a {formFactor === "phone" ? "simulated phone" : "desktop"}</h3>
        {fresh?.error && <p className="detail__error">Lighthouse could not test this page: {fresh.error}</p>}
        {lab ? (
          <>
            <p className="muted">Tested {when(lab.at)}.</p>
            <dl className="lab-scores">
              {METRICS.filter((m) => m.id !== "inp")
                .concat([TBT])
                .map((def) => {
                  const key = (def === TBT ? "tbt" : def.id) as keyof typeof lab;
                  const value = lab[key] as number | null;
                  const rating = rate(def, value);
                  return (
                    <div key={def.label} className="lab-score">
                      <dt>{def.label}</dt>
                      <dd className={rating ? `lab-score__value lab-score__value--${rating}` : "lab-score__value"}>
                        <RatingIcon rating={rating} />
                        {format(def, value)}
                        {rating && <span className="visually-hidden">, {RATING_WORDS[rating]}</span>}
                      </dd>
                    </div>
                  );
                })}
            </dl>
            <h4>What to fix</h4>
            {problems ? <AuditList failing={problems} /> : <p className="muted">Run Lighthouse to see what to fix.</p>}
          </>
        ) : (
          !fresh?.error && <p className="muted">{running ? "Lighthouse is testing this page…" : "No lab test yet. Run Lighthouse to test this page now."}</p>
        )}
      </section>
    </section>
  );
}
