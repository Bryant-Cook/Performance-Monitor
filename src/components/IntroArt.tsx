// src/components/IntroArt.tsx
// The icon's tile grid, grown into bars that rise like a speed chart. Decorative.

const ROWS = 6;
// Filled tiles in each bar, left to right.
const BARS = [1, 2, 2, 3, 4, 4, 5, 6];

export default function IntroArt() {
  return (
    <div className="art art--bars" aria-hidden="true">
      {BARS.flatMap((height, col) =>
        Array.from({ length: ROWS }, (_, row) => {
          // Rows count from the top; a bar fills from the bottom.
          const fromBottom = ROWS - 1 - row;
          const kind = fromBottom === height - 1 ? " art__tile--top" : fromBottom < height ? " art__tile--on" : "";
          // Each bar grows from the bottom up, one bar after another.
          return <span key={`${col}-${row}`} className={`art__tile art__tile--d${Math.min(14, col + fromBottom)}${kind}`} />;
        }),
      )}
    </div>
  );
}
