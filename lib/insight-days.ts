"use client";

import { useMemo } from "react";
import { localDay } from "./day";
import { useSummary } from "./hooks";
import type { DayTotals } from "./insights";
import type { SummaryRow } from "./types";

/** History's day rows as the shape the insights use. A day counts as logged when it has at least one meal. */
export const toDayTotals = (r: SummaryRow): DayTotals => ({
  day: String(r.bucket).slice(0, 10),
  calories: r.calories,
  protein_g: r.protein_g,
  fiber_g: r.fiber_g,
  sodium_mg: r.sodium_mg,
  logged: r.meals > 0,
  weight_kg: r.avg_weight_kg,
});

/** The last `count` days up to today, one row each, for streaks, gaps and the adaptive target. */
export function useInsightDays(count = 28) {
  const { start, end } = useMemo(() => {
    const now = new Date();
    return { start: localDay(new Date(now.getFullYear(), now.getMonth(), now.getDate() - (count - 1))), end: localDay(now) };
  }, [count]);
  const { rows, loading } = useSummary(start, end, "day");
  const days = useMemo(() => rows.map(toDayTotals), [rows]);
  return { days, today: end, loading };
}
