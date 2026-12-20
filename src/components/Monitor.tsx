"use client";
// src/components/Monitor.tsx
// The dashboard: add sites, pick phone or desktop, scan the grid, and pick a
// site to see its details. Real-visitor data comes from Google's Chrome UX
// Report, lab data from Lighthouse (in this browser on demand, and from the
// Mac every morning).

import { useCallback, useEffect, useId, useRef, useState } from "react";
import { addSite, getLab, getMe, normalizeUrl, removeSite, siteName, type Me, type StoredAudits } from "@/lib/api";
import { fieldHistory, fieldSummary } from "@/lib/crux";
import { runLighthouse } from "@/lib/lighthouse";
import { METRICS, RATING_WORDS, type FormFactor, type Rating } from "@/lib/metrics";
import { latestLab, rowCells, worst } from "@/lib/rows";
import type { FieldHistory, FieldSummary, LabPoint, LabResult } from "@/lib/types";
import { fromQuery, toQuery } from "@/lib/share";
import EmailForm from "./EmailForm";
import RatingIcon from "./RatingIcon";
import SiteDetail from "./SiteDetail";

const KEY = process.env.NEXT_PUBLIC_GOOGLE_KEY ?? "";
const RUNS_KEY = "pm-runs";
const k = (url: string, f: FormFactor) => `${url}|${f}`;
// "eu.wrangler.com" in a link matches the saved "https://eu.wrangler.com/".
const sameSite = (a: string, b: string) => {
  const bare = (u: string) => normalizeUrl(u).toLowerCase().replace(/\/$/, "");
  return bare(a) === bare(b);
};
const CELL: Record<Rating, string> = { poor: "cell--error", "needs-improvement": "cell--warning", good: "cell--good" };

export default function Monitor() {
  const ids = { add: useId(), addHint: useId() };
  const [me, setMe] = useState<Me | null>(null);
  const [loadError, setLoadError] = useState("");
  const [formFactor, setFormFactor] = useState<FormFactor>("phone");
  const [field, setField] = useState<Record<string, FieldSummary | null>>({});
  const [history, setHistory] = useState<Record<string, FieldHistory | null>>({});
  const [lab, setLab] = useState<Record<string, { points: LabPoint[]; audits: StoredAudits }>>({});
  const [runs, setRuns] = useState<Record<string, LabResult>>({});
  const [running, setRunning] = useState<Set<string>>(new Set());
  const [selected, setSelected] = useState<string | null>(null);
  const [input, setInput] = useState("");
  const [addError, setAddError] = useState("");
  const [status, setStatus] = useState("");
  const detailHeading = useRef<HTMLHeadingElement>(null);
  const requested = useRef(new Set<string>());
  const autoTried = useRef(new Set<string>());

  const run = useCallback(async (url: string, f: FormFactor) => {
    const key = k(url, f);
    setRunning((s) => new Set(s).add(key));
    setStatus(`Running Lighthouse on ${siteName(url)}. This takes about 30 seconds.`);
    const result = await runLighthouse(url, KEY, f);
    setRuns((r) => {
      const next = { ...r, [key]: result };
      try {
        localStorage.setItem(RUNS_KEY, JSON.stringify(next));
      } catch {
        // Storage full or blocked: the result still shows until the page closes.
      }
      return next;
    });
    setRunning((s) => {
      const next = new Set(s);
      next.delete(key);
      return next;
    });
    setStatus(result.error ? `Lighthouse could not test ${siteName(url)}.` : `Lighthouse finished testing ${siteName(url)}: speed score ${result.score ?? "unknown"}.`);
  }, []);

  // First load: this browser's sites, saved test runs, and the view in the link
  // (?sites=a.com,b.com&site=a.com&device=desktop) from a bookmark or the email button.
  useEffect(() => {
    let live = true;
    (async () => {
      try {
        const saved = JSON.parse(localStorage.getItem(RUNS_KEY) ?? "{}") as Record<string, LabResult>;
        if (live) setRuns(saved);
      } catch {
        // Nothing saved yet.
      }
      let result = await getMe();
      const link = fromQuery(window.location.search);
      // Sites in the link that this browser does not list yet are added to it.
      for (const site of link.sites) {
        if (result.sites?.some((s) => sameSite(s.url, site))) continue;
        const added = await addSite(normalizeUrl(site));
        if (!added.error) result = added;
      }
      if (!live) return;
      if (result.error) setLoadError(result.error);
      else {
        setMe(result);
        if (link.device === "desktop") setFormFactor("desktop");
        const linked = link.site ? result.sites.find((s) => sameSite(s.url, link.site!))?.url : undefined;
        setSelected((s) => s ?? linked ?? result.sites[0]?.url ?? null);
      }
    })();
    return () => {
      live = false;
    };
  }, []);

  // Keep the view in the address bar, so a bookmark opens the same sites, site, and device.
  useEffect(() => {
    if (!me) return;
    const query = toQuery({ sites: me.sites.map((s) => s.url), site: selected, device: formFactor });
    window.history.replaceState(null, "", window.location.pathname + query);
  }, [me, selected, formFactor]);

  // Real-visitor data and the stored lab history for every site.
  useEffect(() => {
    if (!me) return;
    for (const site of me.sites) {
      const fk = k(site.url, formFactor);
      if (!requested.current.has(`field:${fk}`)) {
        requested.current.add(`field:${fk}`);
        fieldSummary(site.url, formFactor, KEY)
          .catch(() => null)
          .then((summary) => setField((f) => ({ ...f, [fk]: summary })));
      }
      if (!requested.current.has(`lab:${site.url}`)) {
        requested.current.add(`lab:${site.url}`);
        getLab(site.url).then((r) => setLab((l) => ({ ...l, [site.url]: { points: r.points ?? [], audits: r.audits ?? {} } })));
      }
    }
  }, [me, formFactor]);

  // A site with no lab result for this device gets one test, two sites at a time,
  // so the Speed and Access columns fill in without anyone pressing a button.
  useEffect(() => {
    if (!me || !KEY) return;
    const waiting = me.sites.filter((site) => {
      const key = k(site.url, formFactor);
      const stored = lab[site.url];
      // A saved failed test does not count: the site gets tested again on the next visit.
      if (!stored || autoTried.current.has(key) || (runs[key] && !runs[key].error) || running.has(key)) return false;
      return !stored.points.some((p) => p.formFactor === formFactor);
    });
    const free = Math.max(0, 2 - running.size);
    for (const site of waiting.slice(0, free)) {
      autoTried.current.add(k(site.url, formFactor));
      run(site.url, formFactor);
    }
  }, [me, lab, runs, running, formFactor, run]);

  // Weekly history for the picked site only: it is the biggest request.
  useEffect(() => {
    if (!selected) return;
    const fk = k(selected, formFactor);
    if (requested.current.has(`history:${fk}`)) return;
    requested.current.add(`history:${fk}`);
    fieldHistory(selected, formFactor, KEY)
      .catch(() => null)
      .then((h) => setHistory((all) => ({ ...all, [fk]: h })));
  }, [selected, formFactor]);

  async function add(event: React.FormEvent) {
    event.preventDefault();
    const url = normalizeUrl(input);
    setAddError("");
    const result = await addSite(url);
    if (result.error) return setAddError(result.error);
    setMe(result);
    setInput("");
    const added = result.sites.find((s) => s.url === url || siteName(s.url) === siteName(url))?.url ?? url;
    setSelected(added);
    // A new site has no lab data yet, so test it now.
    if (!runs[k(added, formFactor)]) run(added, formFactor);
  }

  async function remove(url: string) {
    const result = await removeSite(url);
    if (result.error) return setStatus(result.error);
    setMe(result);
    setSelected(result.sites[0]?.url ?? null);
    setStatus(`Removed ${siteName(url)}.`);
  }

  function pick(url: string) {
    setSelected(url);
    requestAnimationFrame(() => detailHeading.current?.focus());
  }

  const sites = me?.sites ?? [];
  const rows = sites.map((site) => {
    const fk = k(site.url, formFactor);
    const labData = lab[site.url];
    const latest = latestLab(labData?.points ?? [], runs[fk], formFactor);
    const summary = field[fk];
    const cells = rowCells(summary, latest);
    const source = summary ? "Real visitors" : latest ? "Lab test" : running.has(fk) ? "Testing…" : summary === undefined ? "Loading…" : "No data yet";
    return { site, cells, source, worst: worst(cells), testing: running.has(fk) };
  });
  const counts = { poor: 0, "needs-improvement": 0, good: 0 } as Record<Rating, number>;
  rows.forEach((r) => r.worst && counts[r.worst]++);
  const device = formFactor === "phone" ? "phones" : "desktops";

  return (
    <>
      <form className="add" onSubmit={add} aria-describedby={ids.addHint}>
        <div className="add__field">
          <label htmlFor={ids.add}>Add a site</label>
          <input
            id={ids.add}
            type="text"
            inputMode="url"
            autoComplete="url"
            autoCapitalize="none"
            spellCheck={false}
            required
            placeholder="example.com"
            value={input}
            onChange={(e) => setInput(e.target.value)}
            aria-invalid={addError ? true : undefined}
          />
        </div>
        <div className="add__field">
          <span className="schedule__spacer" aria-hidden="true">
            &nbsp;
          </span>
          <button type="submit" className="button button--primary">
            Add site
          </button>
        </div>
        <p className="field__hint add__hint" id={ids.addHint}>
          A home page or any page. Your list is kept for this browser only.
        </p>
        {addError && <p className="field__error add__hint">{addError}</p>}
      </form>

      {loadError && <p className="field__error">{loadError}</p>}

      {me && sites.length === 0 && (
        <section className="block empty">
          <h2>No sites yet</h2>
          <p className="muted">Add a site above. The monitor shows Google&apos;s real-visitor data when it has some, and runs a Lighthouse test right away.</p>
        </section>
      )}

      {sites.length > 0 && (
        <section className="results" aria-labelledby="sites-title">
          <div className="results__head">
            <div>
              <h2 id="sites-title">Your sites</h2>
              <p className="muted">
                On {device}: {counts.poor} poor, {counts["needs-improvement"]} need improvement, {counts.good} good. Pick a site to see its trends and
                what to fix.
              </p>
            </div>
            <fieldset className="toggle">
              <legend className="visually-hidden">Device</legend>
              {(["phone", "desktop"] as FormFactor[]).map((f) => (
                <label key={f} className="toggle__option">
                  <input type="radio" name="form-factor" value={f} checked={formFactor === f} onChange={() => setFormFactor(f)} />
                  <span>{f === "phone" ? "Phone" : "Desktop"}</span>
                </label>
              ))}
            </fieldset>
          </div>

          <div className="grid-wrap">
            <table className="grid">
              <caption className="visually-hidden">Speed and accessibility for each site on {device}. Pick a site to see details.</caption>
              <thead>
                <tr>
                  <th scope="col" className="grid__lang">
                    Site
                  </th>
                  {METRICS.map((m) => (
                    <th scope="col" key={m.id}>
                      <abbr title={m.name}>{m.label}</abbr>
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {rows.map((row) => (
                  <tr key={row.site.url} className={row.site.url === selected ? "is-picked" : undefined}>
                    <th scope="row">
                      <button type="button" className="grid__pick" aria-pressed={row.site.url === selected} aria-controls="detail-title" onClick={() => pick(row.site.url)}>
                        <span className="grid__name">{siteName(row.site.url)}</span>
                        <span className="grid__tag">{row.source}</span>
                      </button>
                    </th>
                    {METRICS.map((m) => {
                      const cell = row.cells[m.id];
                      return (
                        <td key={m.id} className={cell.rating ? CELL[cell.rating] : "cell--empty"}>
                          <span className="cell__value">
                            <RatingIcon rating={cell.rating} />
                            {cell.value === null ? <span aria-hidden="true">–</span> : cell.def.id === "inp" && cell.source === "lab" ? `${cell.def.label} ` : null}
                            {cell.value === null ? null : formatCell(cell.def, cell.value)}
                          </span>
                          <span className="visually-hidden">
                            {cell.value === null ? "No data" : `${cell.def.name}, ${RATING_WORDS[cell.rating!]}${cell.source === "lab" ? ", lab test" : ", real visitors"}`}
                          </span>
                        </td>
                      );
                    })}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          <ul className="legend" aria-label="What the colors and marks mean">
            <li>
              <span className="legend__swatch cell--error" aria-hidden="true" /> <RatingIcon rating="poor" /> Poor
            </li>
            <li>
              <span className="legend__swatch cell--warning" aria-hidden="true" /> <RatingIcon rating="needs-improvement" /> Needs improvement
            </li>
            <li>
              <span className="legend__swatch cell--good" aria-hidden="true" /> <RatingIcon rating="good" /> Good
            </li>
            <li>TBT: lab stand-in for INP when there is no real-visitor data</li>
          </ul>

          <details className="glossary">
            <summary>What the columns mean</summary>
            <dl>
              {METRICS.map((m) => (
                <div key={m.id}>
                  <dt>
                    {m.label}: {m.name}
                  </dt>
                  <dd>{m.about}</dd>
                </div>
              ))}
            </dl>
          </details>

          <p className="status" role="status" aria-live="polite">
            {status}
          </p>

          {selected && sites.some((s) => s.url === selected) && (
            <SiteDetail
              url={selected}
              formFactor={formFactor}
              field={field[k(selected, formFactor)]}
              history={history[k(selected, formFactor)]}
              points={lab[selected]?.points ?? []}
              audits={lab[selected]?.audits}
              run={runs[k(selected, formFactor)]}
              running={running.has(k(selected, formFactor))}
              onRun={() => run(selected, formFactor)}
              onRemove={() => remove(selected)}
              headingRef={detailHeading}
            />
          )}
        </section>
      )}

      {me && <EmailForm key={me.email?.email ?? "none"} current={me.email} disabled={sites.length === 0} onChange={setMe} />}
    </>
  );
}

/** Shorter text for the grid cells: 2.7 s, 270 ms, 0.04, 86. */
function formatCell(def: (typeof METRICS)[number], value: number): string {
  if (def.unit === "score") return String(Math.round(value));
  if (def.unit === "unitless") return value.toFixed(2);
  return value >= 1000 ? `${(value / 1000).toFixed(1)} s` : `${Math.round(value)} ms`;
}
