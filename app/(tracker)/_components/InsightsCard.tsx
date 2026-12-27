"use client";

import { ChevronDown, Flame, Info, Leaf, Scale, Sparkles, TrendingUp } from "lucide-react";
import Link from "next/link";
import { useState } from "react";
import { Card, CardContent } from "@/components/ui/card";
import { useAiInsight } from "@/lib/ai-insight-client";
import type { AiInsight } from "@/lib/ai-insight-schema";
import { useFoodIdeas } from "@/lib/food-ideas-client";
import { useInsightDays } from "@/lib/insight-days";
import { adaptiveTarget, fiberTarget, finishedDays, loggingStreak, nutrientGaps, SODIUM_LIMIT_MG, weeklyRecap, weekDots, weekendPattern, type DayTotals, type Gap } from "@/lib/insights";
import { useProfile } from "@/lib/hooks";
import { cn } from "@/lib/utils";
import { SectionTitle } from "./Page";

const LABEL: Record<Gap["nutrient"], string> = { protein: "Protein", fiber: "Fiber", sodium: "Salt (sodium)" };
const WHY: Record<Gap["nutrient"], string> = {
  protein: "Protein keeps you full and protects muscle, especially when you're losing weight.",
  fiber: "Fiber helps digestion, keeps blood sugar steadier and keeps you full for longer.",
  sodium: "Too much salt over time raises blood pressure. Most of it hides in packaged and pickled food.",
};

/** Streak and week at a glance, how the week went against your goals, what you've been missing and the cheapest way to fix it. */
export default function InsightsCard() {
  const { profile } = useProfile();
  const { days, today, loading } = useInsightDays(28);
  const [more, setMore] = useState(false);
  const ai = useAiInsight(!loading && Boolean(profile));
  if (loading || !profile) return null;

  const streak = loggingStreak(days, today);
  const dots = weekDots(days, today);
  // Finished days only: today is still being logged and would pull every average down
  const done = finishedDays(days, today);
  const week = done.slice(-7);
  const recap = weeklyRecap(week, profile);
  const gaps = nutrientGaps(week, profile);
  const pattern = weekendPattern(done);
  const adaptive = profile.sex ? adaptiveTarget({ days, goal: profile.goal, sex: profile.sex, calorieGoal: profile.calorie_goal, weeklyRateKg: profile.weekly_rate_kg ?? null }) : null;
  if (streak.current === 0 && recap.daysLogged === 0) return null;

  const calPct = Math.round((recap.avgCalories / profile.calorie_goal) * 100);
  const wins = winsOf(week, profile, gaps);

  return (
    <Card className="rounded-3xl">
      <CardContent className="grid gap-5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <SectionTitle>Insights</SectionTitle>
          {streak.current > 0 && (
            <span className="inline-flex items-center gap-1.5 rounded-full bg-primary/10 px-3 py-1 text-sm font-semibold text-primary">
              <Flame className="size-4" aria-hidden /> {streak.current}-day streak{streak.best > streak.current ? ` · best ${streak.best}` : ""}
            </span>
          )}
        </div>

        {/* The last 7 days: filled means something was logged */}
        <div className="flex items-center justify-between gap-1" aria-label="Days logged this week">
          {dots.map((d) => (
            <div key={d.day} className="grid justify-items-center gap-1.5">
              <span className={cn("grid size-8 place-items-center rounded-full border text-xs font-bold", d.logged ? "border-primary bg-primary text-primary-foreground" : "text-muted-foreground", d.isToday && !d.logged && "border-dashed border-primary/60")}>
                {d.logged ? "✓" : ""}
              </span>
              <span className={cn("text-[0.7rem] font-semibold", d.isToday ? "text-primary" : "text-muted-foreground")}>{d.weekday}</span>
            </div>
          ))}
        </div>

        {ai.loading && <AiSkeleton />}
        {ai.insight && <AiPanel insight={ai.insight} generatedAt={ai.generatedAt} />}

        {recap.daysLogged > 0 && (
          <div className="grid gap-3 rounded-2xl border bg-muted/30 p-4">
            <p className="text-xs font-bold tracking-[0.16em] text-muted-foreground uppercase">Last {week.length} days</p>
            <div className="grid grid-cols-3 gap-3 text-center">
              <Stat value={`${recap.daysLogged}/${week.length}`} label="days logged" />
              <Stat value={`${recap.proteinDays}/${recap.daysLogged}`} label="protein goal days" />
              <Stat value={recap.weightChangeKg === null ? "–" : `${recap.weightChangeKg > 0 ? "+" : ""}${recap.weightChangeKg} kg`} label="weight change" />
            </div>
            <div className="grid gap-1.5">
              <div className="flex items-baseline justify-between text-sm">
                <span className="font-semibold">{recap.avgCalories.toLocaleString("en-IN")} kcal a day</span>
                <span className="text-muted-foreground">goal {profile.calorie_goal.toLocaleString("en-IN")}</span>
              </div>
              <Bar pct={calPct} tone={calPct > 110 ? "bg-destructive" : calPct < 70 ? "bg-warn" : "bg-primary"} />
              <p className="text-xs text-muted-foreground">
                {calPct > 110 ? `About ${calPct - 100}% over your goal on the days you logged.` : calPct < 70 ? "Well under your goal. If that's not on purpose, some meals may be missing from the log." : "Right around your goal."}
              </p>
            </div>
          </div>
        )}

        {wins.length > 0 && (
          <ul className="grid gap-1.5 text-sm">
            {wins.map((w) => (
              <li key={w} className="flex items-start gap-2">
                <TrendingUp className="mt-0.5 size-4 shrink-0 text-primary" aria-hidden /> {w}
              </li>
            ))}
          </ul>
        )}

        {gaps.length > 0 && (
          <div className="grid gap-3">
            <p className="text-xs font-bold tracking-[0.16em] text-muted-foreground uppercase">{ai.insight ? "The numbers" : "What to work on"}</p>
            {gaps.map((g) => (
              <GapRow key={g.nutrient} gap={g} more={more} compact={Boolean(ai.insight)} />
            ))}
          </div>
        )}

        {pattern && (
          <p className="flex items-start gap-2 rounded-2xl border bg-card px-4 py-3 text-sm">
            <Info className="mt-0.5 size-4 shrink-0 text-primary" aria-hidden />
            <span>
              You eat about <b>{Math.abs(pattern.diffPct)}% {pattern.diffPct > 0 ? "more" : "less"}</b> on weekends ({pattern.weekendAvg.toLocaleString("en-IN")} vs {pattern.weekdayAvg.toLocaleString("en-IN")} kcal).{" "}
              {pattern.diffPct > 0 ? "Planning Saturday and Sunday meals ahead is the easiest way to close it." : "If you're not trying to, check that weekend meals are being logged."}
            </span>
          </p>
        )}

        {adaptive && (
          <Link href="/profile?tab=targets" className="flex items-center justify-between gap-3 rounded-2xl border border-primary/25 bg-gradient-to-r from-primary/10 to-transparent px-4 py-3 text-sm">
            <span className="flex items-start gap-2">
              <Scale className="mt-0.5 size-4 shrink-0 text-primary" aria-hidden />
              <span>
                Your calorie goal may need a change: your real numbers point to <b>{adaptive.calories.toLocaleString("en-IN")} kcal</b> ({adaptive.change > 0 ? "+" : ""}
                {adaptive.change}).
              </span>
            </span>
            <span className="shrink-0 font-semibold text-primary">Review</span>
          </Link>
        )}

        <div className="grid gap-2">
          {gaps.length > 0 && !ai.insight && (
            <button type="button" onClick={() => setMore((m) => !m)} className="inline-flex w-fit items-center gap-1 text-sm font-semibold text-primary" aria-expanded={more}>
              {more ? "Fewer food ideas" : "More food ideas"} <ChevronDown className={cn("size-4 transition-transform", more && "rotate-180")} aria-hidden />
            </button>
          )}
          <p className="text-xs text-muted-foreground">
            The numbers are worked out from your logs each time you open Today, using finished days only. The coach note above is written by AI once a day from those numbers. It isn&apos;t medical advice.
            Food ideas come from the app&apos;s dish database for your diet, and any price is a rough estimate for one serving. Diet tags are worked out from dish names, so with a vegan diet, check for ghee or dairy.
          </p>
        </div>
      </CardContent>
    </Card>
  );
}

/** Things going well, so the card isn't only problems. */
function winsOf(week: DayTotals[], goals: { calorie_goal: number; protein_goal_g: number }, gaps: Gap[]) {
  const logged = week.filter((d) => d.logged);
  if (logged.length < 3) return [];
  const out: string[] = [];
  const has = (n: Gap["nutrient"]) => gaps.some((g) => g.nutrient === n);
  const avg = (pick: (d: DayTotals) => number) => logged.reduce((s, d) => s + pick(d), 0) / logged.length;
  if (!has("protein") && avg((d) => d.protein_g) >= goals.protein_goal_g * 0.9) out.push("Protein is on target. That's the hardest one for most vegetarian diets.");
  if (!has("fiber") && avg((d) => d.fiber_g) >= fiberTarget(goals.calorie_goal)) out.push("Fiber is on target.");
  if (!has("sodium") && avg((d) => d.sodium_mg) <= SODIUM_LIMIT_MG) out.push("Salt is under the 2,000 mg limit.");
  if (logged.length >= 6) out.push(`You logged ${logged.length} of the last ${week.length} days. Consistent logging is what makes the other numbers trustworthy.`);
  return out;
}

function Stat({ value, label }: { value: string; label: string }) {
  return (
    <div>
      <p className="font-heading text-2xl leading-tight">{value}</p>
      <p className="text-xs text-muted-foreground">{label}</p>
    </div>
  );
}

function Bar({ pct, tone }: { pct: number; tone: string }) {
  return (
    <div className="h-2 overflow-hidden rounded-full bg-muted" role="presentation">
      <div className={cn("h-full rounded-full", tone)} style={{ width: `${Math.min(100, Math.max(3, pct))}%` }} />
    </div>
  );
}

function GapRow({ gap, more, compact }: { gap: Gap; more: boolean; compact: boolean }) {
  const need = gap.nutrient === "sodium" ? null : gap.nutrient;
  const low = gap.kind === "low";
  const pct = Math.round((gap.avg / gap.target) * 100);
  const deficit = low ? gap.target - gap.avg : 0;
  const { foods, fix } = useFoodIdeas(need, { limit: compact ? 1 : more ? 9 : 4, deficit });
  const picks = compact ? [] : foods;
  const key = need === "protein" ? "protein_g" : "fiber_g";

  return (
    <div className="grid gap-2 rounded-2xl border bg-card px-4 py-3 text-sm">
      <div className="flex items-baseline justify-between gap-3">
        <p className="flex items-center gap-2 font-semibold">
          <Leaf className="size-4 text-primary" aria-hidden /> {LABEL[gap.nutrient]}
        </p>
        <p className="text-muted-foreground">
          <b className={low ? "text-warn" : "text-destructive"}>
            {gap.avg.toLocaleString("en-IN")} {gap.unit}
          </b>{" "}
          a day · {low ? "target" : "limit"} {gap.target.toLocaleString("en-IN")} {gap.unit}
        </p>
      </div>
      <Bar pct={pct} tone={low ? "bg-warn" : "bg-destructive"} />
      {!compact && <p className="text-xs text-muted-foreground">{WHY[gap.nutrient]}</p>}
      {!compact && <p>{gap.tip}</p>}
      {fix && (
        <p className="rounded-xl bg-primary/10 px-3 py-2">
          <b>Easy fix:</b> {fix.servings} × {fix.food.name} ({fix.food.serving}) a day gives about {fix.gives} g {need}
          {fix.short ? ", which closes most of the gap" : ", enough to close it"}
          {fix.rupees !== null ? `, for about ₹${fix.rupees}` : ""}.
        </p>
      )}
      {picks.length > 0 && (
        <ul className="flex flex-wrap gap-1.5">
          {picks.map((f) => (
            <li key={f.name} className="rounded-full border bg-muted/40 px-2.5 py-1 text-xs">
              <b>{f.name}</b>{f.region ? ` (${f.region})` : ""} · {f[key]} g · {f.kcal} kcal{f.rupees !== null ? ` · ~₹${f.rupees}` : ""}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

const TOPIC_ICON = { weight: Scale, weekend: Info } as const;

/** The AI's note: a headline and summary, what's going well, and up to three things to work on with real, priced foods. */
function AiPanel({ insight, generatedAt }: { insight: AiInsight; generatedAt?: string }) {
  return (
    <div className="grid gap-4 rounded-2xl border border-primary/25 bg-gradient-to-br from-primary/10 to-transparent p-4">
      <div className="flex items-center justify-between gap-3">
        <p className="inline-flex items-center gap-1.5 text-xs font-bold tracking-[0.16em] text-primary uppercase">
          <Sparkles className="size-4" aria-hidden /> Coach note
        </p>
        {generatedAt && <span className="text-xs text-muted-foreground">AI-written {new Date(generatedAt).toLocaleTimeString(undefined, { hour: "numeric", minute: "2-digit" })}</span>}
      </div>
      <div className="grid gap-1.5">
        <h3 className="font-heading text-2xl leading-tight">{insight.headline}</h3>
        <p className="text-sm text-muted-foreground">{insight.summary}</p>
      </div>
      {insight.wins.length > 0 && (
        <ul className="grid gap-1.5 text-sm">
          {insight.wins.map((w) => (
            <li key={w} className="flex items-start gap-2">
              <TrendingUp className="mt-0.5 size-4 shrink-0 text-primary" aria-hidden /> {w}
            </li>
          ))}
        </ul>
      )}
      {insight.focus.map((f) => {
        const Icon = TOPIC_ICON[f.topic as keyof typeof TOPIC_ICON] ?? Leaf;
        return (
          <div key={f.title} className="grid gap-2 rounded-2xl border bg-card px-4 py-3 text-sm">
            <p className="flex items-center gap-2 font-semibold">
              <Icon className="size-4 text-primary" aria-hidden /> {f.title}
            </p>
            <p className="text-muted-foreground">{f.why}</p>
            <p>{f.action}</p>
            {f.foods.length > 0 && (
              <ul className="flex flex-wrap gap-1.5">
                {f.foods.map((food) => (
                  <li key={food.name} className="rounded-full border bg-muted/40 px-2.5 py-1 text-xs">
                    <b>{food.name}</b>{food.region ? ` (${food.region})` : ""} · {food.protein_g} g protein · {food.fiber_g} g fiber · {food.kcal} kcal{food.rupees !== null ? ` · ~₹${food.rupees}` : ""}
                  </li>
                ))}
              </ul>
            )}
          </div>
        );
      })}
      {insight.closing && <p className="text-sm font-medium">{insight.closing}</p>}
    </div>
  );
}

function AiSkeleton() {
  return (
    <div className="grid animate-pulse gap-3 rounded-2xl border bg-muted/30 p-4" aria-label="Writing your coach note" role="status">
      <div className="h-3 w-24 rounded bg-muted" />
      <div className="h-6 w-3/4 rounded bg-muted" />
      <div className="h-3 w-full rounded bg-muted" />
      <div className="h-3 w-5/6 rounded bg-muted" />
    </div>
  );
}
