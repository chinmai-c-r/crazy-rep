"use client";

import { Activity } from "lucide-react";
import { Button } from "@/components/ui/button";
import { useInsightDays } from "@/lib/insight-days";
import { adaptiveTarget } from "@/lib/insights";
import { useProfile } from "@/lib/hooks";
import { fmt } from "@/lib/nutrition";

/**
 * Suggests a new calorie goal from what you actually ate and how your weight moved over the last four weeks.
 * Shows nothing until there is enough to go on (14 logged days and a few weigh-ins spread over two weeks).
 */
export default function AdaptiveTargetCard({ onApply }: { onApply: (calories: number) => void }) {
  const { profile } = useProfile();
  const { days, loading } = useInsightDays(28);
  if (loading || !profile?.sex) return null;

  const t = adaptiveTarget({ days, goal: profile.goal, sex: profile.sex, calorieGoal: profile.calorie_goal, weeklyRateKg: profile.weekly_rate_kg ?? null });
  if (!t) return null;

  const trend = t.slopeKgPerWeek === 0 ? "steady" : `${t.slopeKgPerWeek > 0 ? "up" : "down"} ${fmt(Math.abs(t.slopeKgPerWeek), 2)} kg a week`;
  return (
    <div className="grid gap-3 rounded-2xl border border-primary/25 bg-gradient-to-r from-primary/10 to-transparent px-4 py-3">
      <div className="flex items-center justify-between gap-3">
        <p className="min-w-0 text-sm">
          <span className="block font-semibold">
            Your real numbers say {fmt(t.calories)} kcal ({t.change > 0 ? "+" : ""}
            {fmt(t.change)})
          </span>
          <span className="text-xs text-muted-foreground">
            Over {t.daysLogged} logged days your weight went {trend}, so you seem to burn about {fmt(t.tdee)} kcal a day.
          </span>
        </p>
        <Button type="button" size="sm" className="shrink-0 rounded-full" onClick={() => onApply(t.calories)}>
          <Activity /> Use
        </Button>
      </div>
      <p className="text-xs text-muted-foreground">Only as good as your logging. Skipped meals and guessed portions make the number too low.</p>
    </div>
  );
}
