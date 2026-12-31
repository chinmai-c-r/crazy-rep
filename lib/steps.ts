/** Daily step goal, shown on Today and on the History steps chart. */
export const STEP_GOAL = 10_000;

/** One row of step_days. */
export type StepRow = { day: string; steps: number };

/** A bar on the steps chart: one day, or the average day of a week or month. `day` is the period's first day. */
export type StepPeriod = {
  day: string;
  /** Steps that day, or the average per recorded day in the period */
  steps: number;
  /** Days with a step count in the period */
  days: number;
  /** Days in the period that reached the goal */
  goalDays: number;
  /** Most steps on a single day in the period */
  best: number;
};

/** Days that recorded nothing are usually a watch left on the charger, not a day without walking: leave them out. */
const counted = (rows: StepRow[]) => rows.filter((r) => r.steps > 0);

/** Step days grouped into days, weeks (starting Monday) or months, oldest first. */
export function groupSteps(rows: StepRow[], bucket: "day" | "week" | "month"): StepPeriod[] {
  const keyOf = (day: string) => {
    if (bucket === "day") return day;
    if (bucket === "month") return `${day.slice(0, 7)}-01`;
    const d = new Date(`${day}T00:00:00Z`);
    d.setUTCDate(d.getUTCDate() - ((d.getUTCDay() + 6) % 7));
    return d.toISOString().slice(0, 10);
  };
  const groups = new Map<string, number[]>();
  for (const r of counted(rows)) groups.set(keyOf(r.day), [...(groups.get(keyOf(r.day)) ?? []), r.steps]);
  return [...groups]
    .map(([day, list]) => ({
      day,
      steps: Math.round(list.reduce((s, v) => s + v, 0) / list.length),
      days: list.length,
      goalDays: list.filter((v) => v >= STEP_GOAL).length,
      best: Math.max(...list),
    }))
    .sort((a, b) => a.day.localeCompare(b.day));
}

/** Summary across the range: average per recorded day, goal days, best single day and the change from the first half to the second. */
export function stepStats(rows: StepRow[]) {
  const days = counted(rows).sort((a, b) => a.day.localeCompare(b.day));
  const total = days.reduce((s, r) => s + r.steps, 0);
  const best = days.reduce<StepRow | null>((b, r) => (!b || r.steps > b.steps ? r : b), null);
  const avg = (list: StepRow[]) => (list.length ? list.reduce((s, r) => s + r.steps, 0) / list.length : 0);
  const half = Math.floor(days.length / 2);
  // Needs a few days on each side before the comparison means anything
  const change = half >= 3 ? (avg(days.slice(-half)) - avg(days.slice(0, half))) / (avg(days.slice(0, half)) || 1) : null;
  // Run of goal days ending on the latest recorded day
  let streak = 0;
  for (let i = days.length - 1; i >= 0 && days[i].steps >= STEP_GOAL; i--) streak++;
  return {
    recorded: days.length,
    total,
    average: days.length ? Math.round(total / days.length) : 0,
    goalDays: days.filter((r) => r.steps >= STEP_GOAL).length,
    best,
    change,
    streak,
  };
}

/** Rough distance for a step count, using an average stride of 0.762 m. */
export const stepsToKm = (steps: number) => (steps * 0.762) / 1000;
