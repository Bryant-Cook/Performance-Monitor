// src/components/RatingIcon.tsx
// A shape for each rating, so a rating never depends on color alone:
// a check for good, a triangle for needs improvement, a cross for poor.

import type { Rating } from "@/lib/metrics";

export default function RatingIcon({ rating }: { rating: Rating | null }) {
  if (!rating) return null;
  return (
    <svg className={`rating-icon rating-icon--${rating}`} viewBox="0 0 16 16" aria-hidden="true" focusable="false">
      {rating === "good" && <path d="M3.5 8.5l3 3 6-7" />}
      {rating === "needs-improvement" && <path d="M8 2.5l6 11H2z M8 7v3 M8 11.8v.2" />}
      {rating === "poor" && <path d="M4 4l8 8M12 4l-8 8" />}
    </svg>
  );
}
