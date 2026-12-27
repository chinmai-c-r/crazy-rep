import { CALORIE_FLOOR, dailyDelta, KCAL_PER_KG } from "./weight-plan";
import type { Goal, Sex } from "./types";

/** One day of eating, from the history summary (day buckets) or built from meals on the server. */
export type DayTotals = {
  /** "2026-11-06" in the user's timezone */
  day: string;
  calories: number;
  protein_g: number;
  fiber_g: number;
  sodium_mg: number;
  /** Whether anything was logged that day */
  logged: boolean;
  /** Average weigh-in that day, kg */
  weight_kg: number | null;
};

const DAY_MS = 86_400_000;
const dayNumber = (day: string) => Math.round(Date.parse(`${day}T00:00:00Z`) / DAY_MS);
const isoOf = (n: number) => new Date(n * DAY_MS).toISOString().slice(0, 10);

function bestStreak(logged: Set<string>) {
  const nums = [...logged].map(dayNumber).sort((a, b) => a - b);
  let best = 0;
  let run = 0;
  nums.forEach((n, i) => {
    run = i > 0 && n === nums[i - 1] + 1 ? run + 1 : 1;
    best = Math.max(best, run);
  });
  return best;
}

/**
 * Consecutive days with something logged, ending today. A day still in progress doesn't break the streak,
 * so someone who hasn't eaten yet today keeps yesterday's count. `days` must include today.
 */
export function loggingStreak(days: Pick<DayTotals, "day" | "logged">[], today: string) {
  const logged = new Set(days.filter((d) => d.logged).map((d) => d.day));
  let cursor = dayNumber(today);
  if (!logged.has(isoOf(cursor))) cursor -= 1;
  let current = 0;
  while (logged.has(isoOf(cursor))) {
    current++;
    cursor -= 1;
  }
  return { current, best: Math.max(bestStreak(logged), current) };
}

export type Goals = { calorie_goal: number; protein_goal_g: number };

export type Recap = {
  daysLogged: number;
  avgCalories: number;
  /** Days the protein goal was reached (within 10%), out of the days logged */
  proteinDays: number;
  avgProtein: number;
  /** Change from the first to the last weigh-in in the period, kg; null with fewer than two */
  weightChangeKg: number | null;
};

/** The numbers for a week: only days with something logged count towards averages, so a skipped day isn't a 0-calorie day. */
export function weeklyRecap(days: DayTotals[], goals: Goals): Recap {
  const logged = days.filter((d) => d.logged);
  const n = logged.length;
  const avg = (pick: (d: DayTotals) => number) => (n ? Math.round(logged.reduce((s, d) => s + pick(d), 0) / n) : 0);
  const weights = days.filter((d) => d.weight_kg !== null).sort((a, b) => a.day.localeCompare(b.day));
  const change = weights.length >= 2 ? Math.round((weights[weights.length - 1].weight_kg! - weights[0].weight_kg!) * 10) / 10 : null;
  return {
    daysLogged: n,
    avgCalories: avg((d) => d.calories),
    avgProtein: avg((d) => d.protein_g),
    proteinDays: logged.filter((d) => d.protein_g >= goals.protein_goal_g * 0.9).length,
    weightChangeKg: change,
  };
}

/** The push notification text for a week. Short, because it's read on a lock screen. */
export function recapMessage(r: Recap, goals: Goals) {
  if (r.daysLogged === 0) return { title: "Your week in Crazy Rep", body: "You didn't log anything this week. Start fresh tomorrow: even one meal a day counts." };
  const parts = [
    `${r.daysLogged}/7 days logged`,
    `${r.avgCalories.toLocaleString("en-IN")} kcal a day (goal ${goals.calorie_goal.toLocaleString("en-IN")})`,
    `protein goal hit ${r.proteinDays} of ${r.daysLogged} days`,
  ];
  if (r.weightChangeKg !== null) parts.push(`weight ${r.weightChangeKg > 0 ? "+" : ""}${r.weightChangeKg} kg`);
  return { title: "Your week in Crazy Rep 📊", body: `${parts.join(". ")}.` };
}

export type Gap = {
  nutrient: "protein" | "fiber" | "sodium";
  /** "low" means you fall short of a target, "high" means you go over a limit */
  kind: "low" | "high";
  avg: number;
  target: number;
  unit: string;
  /** What to do about it, in a sentence */
  tip: string;
};

/** Fiber target: about 14 g per 1,000 kcal, never under 25 g (the usual adult guidance). */
export const fiberTarget = (calorieGoal: number) => Math.max(25, Math.round((calorieGoal / 1000) * 14));
/** WHO limit: under 2,000 mg of sodium (5 g of salt) a day. */
export const SODIUM_LIMIT_MG = 2000;

/**
 * Nutrients you miss or overshoot most days. Needs three logged days to say anything, and a nutrient is only flagged
 * when the average is clearly off (under 80% of target, or over 110% of a limit).
 */
export function nutrientGaps(days: DayTotals[], goals: Goals): Gap[] {
  const logged = days.filter((d) => d.logged);
  if (logged.length < 3) return [];
  const avg = (pick: (d: DayTotals) => number) => logged.reduce((s, d) => s + pick(d), 0) / logged.length;
  const gaps: Gap[] = [];

  const protein = avg((d) => d.protein_g);
  if (protein < goals.protein_goal_g * 0.8)
    gaps.push({ nutrient: "protein", kind: "low", avg: Math.round(protein), target: goals.protein_goal_g, unit: "g", tip: "Add a dal, curd, sprouts, soya or eggs to each meal." });

  const fiber = avg((d) => d.fiber_g);
  const fiberGoal = fiberTarget(goals.calorie_goal);
  if (fiber < fiberGoal * 0.8)
    gaps.push({ nutrient: "fiber", kind: "low", avg: Math.round(fiber), target: fiberGoal, unit: "g", tip: "Swap some white rice for roti or millets, and add chana, rajma, sabzi or a guava." });

  const sodium = avg((d) => d.sodium_mg);
  if (sodium > SODIUM_LIMIT_MG * 1.1)
    gaps.push({ nutrient: "sodium", kind: "high", avg: Math.round(sodium), target: SODIUM_LIMIT_MG, unit: "mg", tip: "Pickles, papad, namkeen, instant noodles and packaged snacks add the most salt. Cut one a day." });

  return gaps;
}

export type AdaptiveTarget = {
  /** What the body seems to burn, from what was eaten and how weight moved */
  tdee: number;
  /** The calorie goal this points to */
  calories: number;
  /** Change from the current goal, kcal */
  change: number;
  slopeKgPerWeek: number;
  daysLogged: number;
};

/** Smallest change worth suggesting, and the most a target moves in one step. */
const MIN_CHANGE = 100;
const MAX_STEP = 300;

/** Weight change per day by least squares over weigh-in days, or null without enough spread to trust it. */
export function weightSlope(days: DayTotals[]) {
  const pts = days.filter((d) => d.weight_kg !== null).map((d) => ({ x: dayNumber(d.day), y: d.weight_kg! }));
  if (pts.length < 4) return null;
  const span = Math.max(...pts.map((p) => p.x)) - Math.min(...pts.map((p) => p.x));
  if (span < 14) return null;
  const mx = pts.reduce((s, p) => s + p.x, 0) / pts.length;
  const my = pts.reduce((s, p) => s + p.y, 0) / pts.length;
  const sxx = pts.reduce((s, p) => s + (p.x - mx) ** 2, 0);
  return sxx ? pts.reduce((s, p) => s + (p.x - mx) * (p.y - my), 0) / sxx : null;
}

/**
 * Re-works the calorie goal from what really happened over the last weeks. Calories eaten, minus what the weight change
 * says was stored (or plus what was burned from body mass), is what the body spends. The goal then sits the chosen pace away from that.
 * Returns null when there isn't enough data (under 14 logged days or too few weigh-ins) or when the goal is already close.
 */
export function adaptiveTarget(input: { days: DayTotals[]; goal: Goal; sex: Sex; calorieGoal: number; weeklyRateKg: number | null }): AdaptiveTarget | null {
  const logged = input.days.filter((d) => d.logged && d.calories > 0);
  if (logged.length < 14) return null;
  const slope = weightSlope(input.days);
  if (slope === null) return null;

  const intake = logged.reduce((s, d) => s + d.calories, 0) / logged.length;
  const tdee = Math.round(intake - slope * KCAL_PER_KG);
  // Logging is rarely perfect: a result no body could produce means the data can't be trusted
  if (tdee < 1000 || tdee > 4500) return null;

  const pace = input.goal === "maintain" ? 0 : dailyDelta(input.weeklyRateKg || (input.goal === "lose" ? 0.5 : 0.25)) * (input.goal === "lose" ? -1 : 1);
  const wanted = Math.max(CALORIE_FLOOR[input.sex], Math.round((tdee + pace) / 10) * 10);
  const step = Math.max(-MAX_STEP, Math.min(MAX_STEP, wanted - input.calorieGoal));
  if (Math.abs(step) < MIN_CHANGE) return null;
  return { tdee, calories: Math.round((input.calorieGoal + step) / 10) * 10, change: step, slopeKgPerWeek: Math.round(slope * 7 * 100) / 100, daysLogged: logged.length };
}

/** The last 7 days ending today, oldest first, with whether each had a meal. For the week dots. */
export function weekDots(days: Pick<DayTotals, "day" | "logged">[], today: string) {
  const set = new Set(days.filter((d) => d.logged).map((d) => d.day));
  const end = dayNumber(today);
  return Array.from({ length: 7 }, (_, i) => {
    const day = isoOf(end - 6 + i);
    return { day, logged: set.has(day), weekday: new Date(`${day}T00:00:00Z`).toLocaleDateString("en-IN", { weekday: "narrow", timeZone: "UTC" }), isToday: day === today };
  });
}

export type Pattern = { weekdayAvg: number; weekendAvg: number; diffPct: number };

/**
 * Whether weekends are eaten very differently from weekdays (Saturday and Sunday against Monday to Friday), over the days given.
 * Needs 2 weekend days and 5 weekdays logged, and a gap of at least 15%, or it says nothing.
 */
export function weekendPattern(days: DayTotals[]): Pattern | null {
  const logged = days.filter((d) => d.logged && d.calories > 0);
  const isWeekend = (day: string) => [0, 6].includes(new Date(`${day}T00:00:00Z`).getUTCDay());
  const we = logged.filter((d) => isWeekend(d.day));
  const wd = logged.filter((d) => !isWeekend(d.day));
  if (we.length < 2 || wd.length < 5) return null;
  const avg = (xs: DayTotals[]) => xs.reduce((s, d) => s + d.calories, 0) / xs.length;
  const diffPct = Math.round(((avg(we) - avg(wd)) / avg(wd)) * 100);
  return Math.abs(diffPct) >= 15 ? { weekdayAvg: Math.round(avg(wd)), weekendAvg: Math.round(avg(we)), diffPct } : null;
}

/** The days that are finished: everything except today, which is still being logged and would pull averages down. */
export const finishedDays = (days: DayTotals[], today: string) => days.filter((d) => d.day !== today);

/** A `history_summary` row (numbers may arrive as strings) as a day of totals. */
export const dayFromSummary = (r: Record<string, unknown>): DayTotals => ({
  day: String(r.bucket).slice(0, 10),
  calories: Number(r.calories),
  protein_g: Number(r.protein_g),
  fiber_g: Number(r.fiber_g),
  sodium_mg: Number(r.sodium_mg),
  logged: Number(r.meals) > 0,
  weight_kg: r.avg_weight_kg === null || r.avg_weight_kg === undefined ? null : Number(r.avg_weight_kg),
});
