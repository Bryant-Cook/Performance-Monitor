"use client";
// src/components/TrendChart.tsx
// One metric over time: a 2px line, dashed "Good" and "Poor" threshold lines,
// a crosshair that follows the pointer or the arrow keys, and a table view.
// Everything is positioned with SVG attributes, so there are no inline styles.

import { useEffect, useId, useRef, useState } from "react";
import { format, rate, RATING_WORDS, type MetricDef } from "@/lib/metrics";

interface Props {
  def: MetricDef;
  /** Short date labels, oldest first. */
  dates: string[];
  values: Array<number | null>;
  /** What the points are, for the caption: "Real visitors, weekly" or "Lab test, daily". */
  caption: string;
}

// The chart draws at its real width, so text stays 12px on a phone instead of
// shrinking with a scaled-down picture. Height is fixed.
const H = 200;

/** Clean tick steps: 1, 2, 2.5, 5 times a power of ten. */
function niceMax(max: number): { top: number; step: number } {
  const raw = max / 4;
  const pow = 10 ** Math.floor(Math.log10(raw || 1));
  const step = [1, 2, 2.5, 5, 10].map((m) => m * pow).find((s) => s >= raw) ?? 10 * pow;
  return { top: Math.ceil(max / step) * step, step };
}

const shortDate = (iso: string) => {
  const d = new Date(`${iso.slice(0, 10)}T12:00:00`);
  return Number.isNaN(d.getTime()) ? iso : d.toLocaleDateString("en-US", { month: "short", day: "numeric" });
};

export default function TrendChart({ def, dates, values, caption }: Props) {
  const ids = { title: useId(), desc: useId() };
  const [hover, setHover] = useState<number | null>(null);
  const box = useRef<HTMLElement>(null);
  const [W, setW] = useState(640);
  useEffect(() => {
    const el = box.current;
    if (!el) return;
    const observer = new ResizeObserver(([entry]) => setW(Math.round(Math.min(800, Math.max(260, entry.contentRect.width)))));
    observer.observe(el);
    return () => observer.disconnect();
  }, []);
  // Narrow charts put the threshold names inside the plot, above their lines, so the plot keeps its width.
  const narrow = W < 480;
  const PAD = { top: 14, right: narrow ? 12 : 96, bottom: 30, left: 52 };
  const PLOT_W = W - PAD.left - PAD.right;
  const PLOT_H = H - PAD.top - PAD.bottom;
  const present = values.map((v, i) => [i, v] as const).filter((p): p is readonly [number, number] => p[1] !== null);

  const scale = (() => {
    const peak = Math.max(...present.map((p) => p[1]), def.higherIsBetter ? 100 : def.poor * 1.15);
    const { top, step } = def.higherIsBetter ? { top: 100, step: 25 } : niceMax(peak);
    const x = (i: number) => PAD.left + (dates.length <= 1 ? PLOT_W / 2 : (i / (dates.length - 1)) * PLOT_W);
    const y = (v: number) => PAD.top + PLOT_H - (Math.min(v, top) / top) * PLOT_H;
    const ticks: number[] = [];
    for (let t = 0; t <= top + 1e-9; t += step) ticks.push(t);
    return { x, y, ticks };
  })();

  if (present.length === 0) return null;

  // Break the line where a week has no data, instead of drawing across the gap.
  const segments: string[] = [];
  let current = "";
  values.forEach((v, i) => {
    if (v === null) {
      if (current) segments.push(current);
      current = "";
      return;
    }
    current += `${current ? "L" : "M"}${scale.x(i).toFixed(1)},${scale.y(v).toFixed(1)}`;
  });
  if (current) segments.push(current);

  const [lastIndex, lastValue] = present[present.length - 1];
  const thresholds = [
    { name: "Good", value: def.good },
    { name: "Poor", value: def.poor },
  ];
  // A scale in seconds labels its zero "0 s", not "0 ms".
  const inSeconds = scale.ticks[scale.ticks.length - 1] >= 1000;
  const tickText = (t: number) => (def.unit === "ms" ? (t >= 1000 || (t === 0 && inSeconds) ? `${t / 1000} s` : `${t} ms`) : def.unit === "unitless" ? t.toFixed(2) : String(t));

  const active = hover !== null && values[hover] !== null ? hover : null;
  const tip = active !== null ? { x: scale.x(active), y: scale.y(values[active]!), text: format(def, values[active]), date: shortDate(dates[active]) } : null;
  const tipW = 118;
  const tipX = tip ? Math.min(Math.max(tip.x - tipW / 2, PAD.left), W - PAD.right - tipW + 40) : 0;

  function pick(clientX: number, box: DOMRect) {
    const px = ((clientX - box.left) / box.width) * W;
    let best = present[0][0];
    for (const [i] of present) if (Math.abs(scale.x(i) - px) < Math.abs(scale.x(best) - px)) best = i;
    setHover(best);
  }

  function key(event: React.KeyboardEvent) {
    const order = present.map((p) => p[0]);
    const at = hover === null ? order.length - 1 : order.indexOf(hover);
    if (event.key === "ArrowLeft") setHover(order[Math.max(0, at - 1)]);
    else if (event.key === "ArrowRight") setHover(order[Math.min(order.length - 1, at + 1)]);
    else if (event.key === "Home") setHover(order[0]);
    else if (event.key === "End") setHover(order[order.length - 1]);
    else return;
    event.preventDefault();
  }

  const summary = `${def.name}, ${caption.toLowerCase()}. Latest ${format(def, lastValue)} on ${shortDate(dates[lastIndex])}, rated ${RATING_WORDS[rate(def, lastValue)!].toLowerCase()}.`;

  return (
    <figure className="trend" ref={box}>
      <figcaption className="trend__caption">
        <span className="trend__name">{def.name}</span>
        <span className="muted">{caption}</span>
      </figcaption>
      <svg
        className="trend__svg"
        viewBox={`0 0 ${W} ${H}`}
        role="group"
        aria-labelledby={ids.title}
        aria-describedby={ids.desc}
        tabIndex={0}
        onPointerMove={(e) => pick(e.clientX, e.currentTarget.getBoundingClientRect())}
        onPointerLeave={() => setHover(null)}
        onFocus={() => setHover(present[present.length - 1][0])}
        onBlur={() => setHover(null)}
        onKeyDown={key}
      >
        <title id={ids.title}>{def.name}</title>
        <desc id={ids.desc}>{summary} Use the left and right arrow keys to read each point.</desc>
        {scale.ticks.map((t) => (
          <g key={t}>
            <line className="trend__grid" x1={PAD.left} x2={W - PAD.right} y1={scale.y(t)} y2={scale.y(t)} />
            <text className="trend__tick" x={PAD.left - 8} y={scale.y(t)} dy="0.32em" textAnchor="end">
              {tickText(t)}
            </text>
          </g>
        ))}
        {thresholds.map((t) => (
          <g key={t.name}>
            <line className="trend__threshold" x1={PAD.left} x2={W - PAD.right} y1={scale.y(t.value)} y2={scale.y(t.value)} />
            <text
              className="trend__threshold-label"
              x={narrow ? PAD.left + 4 : W - PAD.right + 6}
              y={scale.y(t.value)}
              dy={narrow ? "-0.4em" : "0.32em"}
            >
              {t.name} {format(def, t.value)}
            </text>
          </g>
        ))}
        <text className="trend__tick" x={PAD.left} y={H - 8}>
          {shortDate(dates[0])}
        </text>
        <text className="trend__tick" x={W - PAD.right} y={H - 8} textAnchor="end">
          {shortDate(dates[dates.length - 1])}
        </text>
        {segments.map((d, i) => (
          <path key={i} className="trend__line" d={d} />
        ))}
        {present.length < 3 &&
          present.map(([i, v]) => <circle key={i} className="trend__dot" cx={scale.x(i)} cy={scale.y(v)} r={4} />)}
        <circle className="trend__dot" cx={scale.x(lastIndex)} cy={scale.y(lastValue)} r={4} />
        {!tip && (
          // Inside the plot, left of the last point, so it never meets the threshold names in the right margin.
          <text className="trend__end" x={scale.x(lastIndex) - 8} y={scale.y(lastValue) + (scale.y(lastValue) < PAD.top + 24 ? 20 : -10)} textAnchor="end">
            {format(def, lastValue)}
          </text>
        )}
        {tip && (
          <g className="trend__tip" aria-hidden="true">
            <line className="trend__cross" x1={tip.x} x2={tip.x} y1={PAD.top} y2={PAD.top + PLOT_H} />
            <circle className="trend__dot" cx={tip.x} cy={tip.y} r={5} />
            <rect className="trend__tip-box" x={tipX} y={PAD.top} width={tipW} height={42} rx={4} />
            <text className="trend__tip-value" x={tipX + 10} y={PAD.top + 18}>
              {tip.text}
            </text>
            <text className="trend__tip-date" x={tipX + 10} y={PAD.top + 34}>
              {tip.date}
            </text>
          </g>
        )}
      </svg>
      <p className="visually-hidden" aria-live="polite">
        {tip ? `${tip.date}: ${tip.text}` : ""}
      </p>
      <details className="trend__table">
        <summary>Show as a table</summary>
        <table>
          <caption className="visually-hidden">{def.name} by date</caption>
          <thead>
            <tr>
              <th scope="col">Date</th>
              <th scope="col">{def.label}</th>
              <th scope="col">Rating</th>
            </tr>
          </thead>
          <tbody>
            {dates.map((d, i) => (
              <tr key={`${d}-${i}`}>
                <th scope="row">{shortDate(d)}</th>
                <td>{format(def, values[i])}</td>
                <td>{values[i] === null ? "No data" : RATING_WORDS[rate(def, values[i])!]}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </details>
    </figure>
  );
}
