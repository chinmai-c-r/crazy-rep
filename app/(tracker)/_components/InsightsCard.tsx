"use client";

import { Flame, Leaf } from "lucide-react";
import { Card, CardContent } from "@/components/ui/card";
import { cheapestFor, type FoodPick } from "@/lib/budget-foods";
import { dietOf } from "@/lib/diet";
import { useInsightDays } from "@/lib/insight-days";
import { nutrientGaps, loggingStreak, type Gap } from "@/lib/insights";
import { useProfile } from "@/lib/hooks";
import { SectionTitle } from "./Page";

const LABEL: Record<Gap["nutrient"], string> = { protein: "Protein", fiber: "Fiber", sodium: "Salt (sodium)" };

/** Logging streak, and what you've been missing lately with cheap Indian foods that fix it. */
export default function InsightsCard() {
  const { profile } = useProfile();
  const { days, today, loading } = useInsightDays(28);
  if (loading || !profile) return null;

  const streak = loggingStreak(days, today);
  // Gaps over the last 7 days, so a fix shows up within a week
  const gaps = nutrientGaps(days.slice(-7), profile);
  if (streak.current === 0 && !gaps.length) return null;
  const diet = dietOf(profile);

  return (
    <Card className="rounded-3xl">
      <CardContent className="grid gap-4">
        <div className="flex items-center justify-between gap-3">
          <SectionTitle>Insights</SectionTitle>
          {streak.current > 0 && (
            <span className="inline-flex items-center gap-1.5 rounded-full bg-primary/10 px-3 py-1 text-sm font-semibold text-primary">
              <Flame className="size-4" aria-hidden /> {streak.current}-day streak{streak.best > streak.current ? ` · best ${streak.best}` : ""}
            </span>
          )}
        </div>
        {gaps.length > 0 && (
          <ul className="grid gap-3">
            {gaps.map((g) => (
              <GapRow key={g.nutrient} gap={g} picks={g.nutrient === "sodium" ? [] : cheapestFor(g.nutrient, diet, { limit: 3 })} />
            ))}
          </ul>
        )}
        {gaps.length > 0 && <p className="text-xs text-muted-foreground">Based on the days you logged in the last 7. Prices are rough and change by city and season.</p>}
      </CardContent>
    </Card>
  );
}

function GapRow({ gap, picks }: { gap: Gap; picks: FoodPick[] }) {
  return (
    <li className="grid gap-1.5 rounded-2xl border bg-card px-4 py-3 text-sm">
      <p className="flex items-center gap-2 font-semibold">
        <Leaf className="size-4 text-primary" aria-hidden />
        {LABEL[gap.nutrient]}: {gap.avg.toLocaleString("en-IN")} {gap.unit} a day, {gap.kind === "low" ? "target" : "limit"} {gap.target.toLocaleString("en-IN")} {gap.unit}
      </p>
      <p className="text-muted-foreground">{gap.tip}</p>
      {picks.length > 0 && (
        <p>
          <span className="text-muted-foreground">Budget picks: </span>
          {picks.map((f) => `${f.name} (about ₹${f.rupees})`).join(", ")}
        </p>
      )}
    </li>
  );
}
