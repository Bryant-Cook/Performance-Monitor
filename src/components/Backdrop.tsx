// src/components/Backdrop.tsx
// The tile layer: large rising bars behind the top right of the page. Decorative.

const ROWS = 6;
// Filled tiles in each bar, left to right.
const BARS = [1, 2, 2, 3, 4, 4, 5, 6];

export default function Backdrop() {
  return (
    <div className="backdrop backdrop--bars" aria-hidden="true">
      <div className="backdrop__grid">
        {BARS.flatMap((height, col) =>
          Array.from({ length: ROWS }, (_, row) => {
            // Rows count from the top; a bar fills from the bottom.
            const fromBottom = ROWS - 1 - row;
            const kind = fromBottom === height - 1 ? "tile--top" : fromBottom < height ? "tile--on" : "";
            // Column by column, left to right: the bar grows from the bottom up
            // while the empty tiles above it drop in from the top.
            const delay = kind ? `tile--d${col * 2 + fromBottom}` : `tile--d${col * 2 + row} tile--empty`;
            return <span key={`${col}-${row}`} className={["tile", delay, kind].filter(Boolean).join(" ")} />;
          }),
        )}
      </div>
    </div>
  );
}

// Bar heights for the footer chart: a slow climb with day-to-day wobble.
const SPARK = Array.from({ length: 120 }, (_, i) => Math.max(1, Math.min(4, Math.round(1.4 + (i / 119) * 2.2 + Math.sin(i * 1.7) * 0.7))));

/** A row of small tile bars along the top of the footer. Decorative. */
export function FooterChart() {
  return (
    <div className="spark" aria-hidden="true">
      {SPARK.map((height, i) => (
        <span key={i} className="spark__bar">
          {Array.from({ length: height }, (_, j) => (
            <span key={j} className="spark__tile" />
          ))}
        </span>
      ))}
    </div>
  );
}
