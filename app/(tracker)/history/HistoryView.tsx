"use client";

import { CalendarCheck, Dumbbell, Flame, Footprints, LineChart, Moon, Scale, Search, Sparkles, Target, TrendingDown, TrendingUp, Trophy, UtensilsCrossed } from "lucide-react";
import Link from "next/link";
import { useMemo, useState } from "react";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Card, CardContent } from "@/components/ui/card";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { parseDay } from "@/lib/day";
import { useFirstLogDay, useGoogleStatus, useGoogleSyncing, useProfile, useSleepRange, useStartWeight, useStepBackfill, useStepRange, useSummary } from "@/lib/hooks";
import { fmt } from "@/lib/nutrition";
import { averageOf, fmtSleep, groupNights, nightsOf } from "@/lib/sleep";
import { useOnline } from "@/lib/offline";
import { groupSteps, STEP_GOAL, stepStats } from "@/lib/steps";
import type { SummaryRow } from "@/lib/types";
import { cn } from "@/lib/utils";
import { CaloriesChart, Donut, MiniBars, WeightLine, type CalPoint } from "../_components/charts";
import { toLocalDate } from "../_components/LogSheets";
import { OfflineNote } from "../_components/OfflineBanner";
import SleepChart from "../_components/SleepChart";
import StepsChart from "../_components/StepsChart";
import { Page, PageHeader, SectionTitle } from "../_components/Page";
import { TabBar, type ProfileTab } from "../profile/ProfileTabs";
import MealSearch from "./MealSearch";
import WeightGoalProgress from "./WeightGoalProgress";
import {
  BarChartSkeleton,
  DonutSkeleton,
  HighlightsSkeleton,
  MiniCardSkeleton,
  STICKY,
  TableRowsSkeleton,
  TileRowSkeleton,
  WeightChartSkeleton,
} from "../_components/Skeletons";
import { Highlight, StatTile } from "../_components/StatTile";

type Bucket = "day" | "week" | "month";
const RANGES = {
  "7d": { days: 7, bucket: "day" },
  "30d": { days: 30, bucket: "day" },
  "90d": { days: 90, bucket: "week" },
  "1y": { days: 365, bucket: "week" },
} as const satisfies Record<string, { days: number; bucket: Bucket }>;
/** "All" isn't a fixed length: it runs from the first day anything was logged to today. */
type RangeKey = keyof typeof RANGES | "all";
const TABS: { key: RangeKey; label: string }[] = [
  { key: "7d", label: "7d" },
  { key: "30d", label: "30d" },
  { key: "90d", label: "90d" },
  { key: "1y", label: "1y" },
  { key: "all", label: "All" },
];

/** The window for "All": from the first logged day (a week at least), in days, weeks or months so the chart stays readable. */
function allTime(first: string | null): { days: number; bucket: Bucket } {
  const start = parseDay(first);
  const now = new Date();
  const span = start ? Math.round((new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime() - start.getTime()) / 86_400_000) + 1 : 30;
  const days = Math.max(span, 7);
  return { days, bucket: days <= 60 ? "day" : days <= 400 ? "week" : "month" };
}

const asDate = (bucket: string) => new Date(`${bucket}T00:00`);

function periodLabel(bucket: string, kind: Bucket) {
  const d = asDate(bucket);
  if (kind === "day") return d.toLocaleDateString(undefined, { weekday: "short", month: "short", day: "numeric" });
  if (kind === "week") return `Week of ${d.toLocaleDateString(undefined, { month: "short", day: "numeric", year: "2-digit" })}`;
  return d.toLocaleDateString(undefined, { month: "long", year: "numeric" });
}

/** The label under a bar. Every bar has one; the chart shows as many as fit. */
function axisLabel(bucket: string, kind: Bucket, count: number) {
  const d = asDate(bucket);
  if (kind === "day") return count <= 7 ? d.toLocaleDateString(undefined, { weekday: "short" }) : `${d.getDate()}`;
  if (kind === "week") return d.toLocaleDateString(undefined, { month: "short", day: "numeric" });
  return d.toLocaleDateString(undefined, { month: "short", year: "2-digit" });
}

/** Average per logged day for week/month buckets; the day's total for day buckets. */
const perDay = (r: SummaryRow, v: number, kind: Bucket) => (kind === "day" ? v : r.days_logged ? v / r.days_logged : 0);

const UNIT = { day: "days", week: "weeks", month: "months" } as const;

const hours = (min: number) => (min >= 60 ? `${Math.floor(min / 60)}h ${min % 60}m` : `${min}m`);

type Section = "trends" | "meals";
const VIEWS: ProfileTab[] = [
  { id: "trends", label: "Trends", icon: LineChart },
  { id: "meals", label: "Search meals", icon: Search },
];

export default function HistoryView() {
  const online = useOnline();
  // Trends (the charts) or Meals (search what you've eaten). The choice lives in the address (?view=meals).
  const [section, setSection] = useState<Section>(() => (new URLSearchParams(window.location.search).get("view") === "meals" ? "meals" : "trends"));
  const openView = (next: string) => {
    setSection(next as Section);
    window.history.replaceState(null, "", next === "meals" ? "?view=meals" : window.location.pathname);
  };
  const [picked, setRange] = useState<RangeKey>("30d");
  // Only the last 7 days are kept for offline use, so that's all there is to look at without a connection
  const range: RangeKey = online ? picked : "7d";
  const { first: firstLog, loading: firstLoading } = useFirstLogDay();
  const { days, bucket } = range === "all" ? allTime(firstLog) : RANGES[range];
  const { profile, loading: profileLoading } = useProfile();
  const goal = profile?.calorie_goal ?? 2000;
  const startWeight = useStartWeight();

  const { start, end } = useMemo(() => {
    const today = new Date();
    const first = new Date(today);
    first.setDate(today.getDate() - (days - 1));
    return { start: toLocalDate(first), end: toLocalDate(today) };
  }, [days]);
  const { rows, loading, unavailable, error } = useSummary(start, end, bucket);
  // Fetch the last 7 days whichever range is open, so there's something to read when the connection drops
  const lastWeek = useMemo(() => {
    const today = new Date();
    const first = new Date(today);
    first.setDate(today.getDate() - (RANGES["7d"].days - 1));
    return { start: toLocalDate(first), end: toLocalDate(today) };
  }, []);
  useSummary(lastWeek.start, lastWeek.end, "day");
  const google = useGoogleStatus();
  const syncing = useGoogleSyncing();
  const { rows: sleepRows, loading: sleepLoading } = useSleepRange(start, end, Boolean(google?.sleep) && online);
  const sleepNights = useMemo(() => groupNights(nightsOf(sleepRows), bucket), [sleepRows, bucket]);
  const stepsOn = Boolean(google?.steps) && online;
  const { rows: stepRows, loading: stepsLoading } = useStepRange(start, end, stepsOn);
  const stepsBackfilling = useStepBackfill(days, stepsOn);
  const stepPeriods = useMemo(() => groupSteps(stepRows, bucket), [stepRows, bucket]);
  const steps = useMemo(() => stepStats(stepRows), [stepRows]);
  const stepsByBucket = useMemo(() => new Map(stepPeriods.map((p) => [p.day, p.steps])), [stepPeriods]);
  const bestNight = sleepNights.reduce<(typeof sleepNights)[number] | null>((best, n) => (!best || n.score > best.score ? n : best), null);
  const pending = loading || profileLoading || (range === "all" && firstLoading);
  const unit = bucket === "day" ? "" : " (avg per logged day)";

  const view = useMemo(() => {
    const sum = (k: keyof SummaryRow) => rows.reduce((s, r) => s + (Number(r[k]) || 0), 0);
    const logged = rows.reduce((s, r) => s + r.days_logged, 0);
    const avgKcal = logged ? sum("calories") / logged : 0;
    const avgProtein = logged ? sum("protein_g") / logged : 0;
    const weighed = rows.map((r, slot) => ({ r, slot })).filter((p) => p.r.avg_weight_kg !== null);
    const weightChange = weighed.length > 1 ? weighed[weighed.length - 1].r.avg_weight_kg! - weighed[0].r.avg_weight_kg! : null;

    const active = rows.filter((r) => r.days_logged > 0);
    const onTarget = active.filter((r) => {
      const v = perDay(r, r.calories, bucket);
      return v >= goal * 0.85 && v <= goal * 1.1;
    }).length;
    const peak = active.reduce<SummaryRow | null>((best, r) => (!best || perDay(r, r.calories, bucket) > perDay(best, best.calories, bucket) ? r : best), null);

    const kcalFrom = { protein: sum("protein_g") * 4, carbs: sum("carbs_g") * 4, fat: sum("fat_g") * 9 };
    const kcalTotal = kcalFrom.protein + kcalFrom.carbs + kcalFrom.fat || 1;

    const points: CalPoint[] = rows.map((r) => ({
      key: r.bucket,
      axis: axisLabel(r.bucket, bucket, rows.length),
      title: periodLabel(r.bucket, bucket),
      kcal: perDay(r, r.calories, bucket),
      protein: perDay(r, r.protein_g, bucket),
      carbs: perDay(r, r.carbs_g, bucket),
      fat: perDay(r, r.fat_g, bucket),
      burned: r.burned_kcal,
    }));

    return {
      logged,
      avgKcal,
      avgProtein,
      weightChange,
      weighed,
      onTarget,
      activeCount: active.length,
      peak,
      points,
      meals: sum("meals"),
      burned: sum("burned_kcal"),
      activeMin: sum("active_min"),
      water: sum("water_ml"),
      avgMacroGrams: { protein: avgProtein, carbs: logged ? sum("carbs_g") / logged : 0, fat: logged ? sum("fat_g") / logged : 0 },
      macroPct: { protein: kcalFrom.protein / kcalTotal, carbs: kcalFrom.carbs / kcalTotal, fat: kcalFrom.fat / kcalTotal },
    };
  }, [rows, bucket, goal]);

  const kcalDelta = view.avgKcal - goal;
  const proteinGoal = profile?.protein_goal_g;
  // Weight goal: only for someone who is trying to lose or gain and has set a target
  const weightGoal = profile?.goal === "lose" || profile?.goal === "gain" ? profile.goal : null;
  const targetKg = weightGoal ? Number(profile?.target_weight_kg) || null : null;
  const currentKg = Number(profile?.weight_kg) || null;
  /** Kilos per week over the range on screen, positive when heading toward the goal */
  const trendRate = (() => {
    const a = view.weighed[0];
    const b = view.weighed[view.weighed.length - 1];
    const from = parseDay(a?.r.bucket);
    const to = parseDay(b?.r.bucket);
    if (!a || !b || !from || !to || a === b) return null;
    const weeks = (to.getTime() - from.getTime()) / (7 * 864e5);
    if (weeks < 1) return null;
    const perWeek = (b.r.avg_weight_kg! - a.r.avg_weight_kg!) / weeks;
    return weightGoal === "lose" ? -perWeek : perWeek;
  })();
  const firstW = view.weighed[0]?.r.avg_weight_kg;
  const lastW = view.weighed[view.weighed.length - 1]?.r.avg_weight_kg;

  const switcher = <TabBar tabs={VIEWS} active={section} onChange={openView} label="History sections" pillId="history-tab-pill" />;
  if (section === "meals") {
    return (
      <Page>
        <PageHeader eyebrow="What you've eaten" title="History" />
        {switcher}
        <MealSearch />
      </Page>
    );
  }

  return (
    <Page>
      <PageHeader eyebrow="Your trends" title="History">
        <Tabs value={range} onValueChange={(v) => setRange(v as RangeKey)} className="max-sm:w-full">
          <TabsList className="h-11 rounded-full p-1 max-sm:grid max-sm:w-full max-sm:grid-cols-5">
            {TABS.map(({ key, label }) => (
              <TabsTrigger key={key} value={key} disabled={!online && key !== "7d"} className="rounded-full px-3 sm:px-4">
                {label}
              </TabsTrigger>
            ))}
          </TabsList>
        </Tabs>
      </PageHeader>

      {switcher}

      {!online && !unavailable && <OfflineNote>Offline: showing your last 7 days. Longer ranges need a connection.</OfflineNote>}
      {unavailable && <OfflineNote>Your last 7 days aren&apos;t saved on this device yet. Connect to the internet and open History once to save them.</OfflineNote>}

      {error && online && (
        <Alert variant="destructive">
          <AlertDescription>{error}</AlertDescription>
        </Alert>
      )}

      {pending ? (
        <TileRowSkeleton />
      ) : (
        <section className="grid animate-in grid-cols-2 gap-3 duration-500 fade-in slide-in-from-bottom-2 sm:grid-cols-4">
          <StatTile
            label="Avg calories / day"
            icon={Flame}
            accent="lime"
            value={fmt(view.avgKcal)}
            unit="kcal"
            sub={
              view.logged ? (
                <span className={cn("font-semibold", Math.abs(kcalDelta) <= goal * 0.1 ? "text-primary" : kcalDelta > 0 ? "text-chart-3" : "text-muted-foreground")}>
                  {kcalDelta > 0 ? "+" : ""}
                  {fmt(kcalDelta)} vs goal
                </span>
              ) : (
                "Nothing logged yet"
              )
            }
          />
          <StatTile
            label="Avg protein / day"
            icon={Dumbbell}
            accent="cyan"
            value={fmt(view.avgProtein)}
            unit="g"
            sub={proteinGoal ? `${fmt((view.avgProtein / proteinGoal) * 100)}% of ${fmt(proteinGoal)}g goal` : "Set a goal in Profile"}
          />
          <StatTile
            label="Days logged"
            icon={CalendarCheck}
            accent="orange"
            value={fmt(view.logged)}
            unit={`/ ${days}`}
            sub={
              <span className="flex h-4 items-center">
                <span className="h-1.5 w-full overflow-hidden rounded-full bg-muted">
                  <span className="block h-full rounded-full bg-gradient-to-r from-chart-2 to-primary" style={{ width: `${Math.min((view.logged / days) * 100, 100)}%` }} />
                </span>
              </span>
            }
          />
          <StatTile
            label="Weight change"
            icon={Scale}
            accent="pink"
            value={view.weightChange === null ? "—" : `${view.weightChange > 0 ? "+" : ""}${fmt(view.weightChange, 1)}`}
            unit={view.weightChange === null ? "" : "kg"}
            sub={
              firstW != null && lastW != null && view.weighed.length > 1
                ? `${fmt(firstW, 1)} → ${fmt(lastW, 1)} kg${targetKg ? ` · goal ${fmt(targetKg, 1)}` : ""}`
                : "Log two weigh-ins to see change"
            }
          />
        </section>
      )}

      <Card className="rounded-3xl">
        <CardContent className="grid grid-cols-[minmax(0,1fr)] gap-4">
          <SectionTitle>Calories vs goal{unit}</SectionTitle>
          {pending ? <BarChartSkeleton /> : <CaloriesChart goal={goal} points={view.points} kind={bucket} />}
        </CardContent>
      </Card>

      {google?.connected && (
        <Card className="rounded-3xl">
          <CardContent className="grid grid-cols-[minmax(0,1fr)] gap-4">
            <SectionTitle>Sleep{unit}</SectionTitle>
            {!google.sleep ? (
              <p className="text-sm text-muted-foreground">
                <a href="/api/google-health/connect" className="underline underline-offset-4">
                  Reconnect Google Health
                </a>{" "}
                and allow sleep to see your trends here.
              </p>
            ) : sleepLoading || (syncing && sleepNights.length === 0) ? (
              <BarChartSkeleton />
            ) : sleepNights.length === 0 ? (
              <p className="text-sm text-muted-foreground">No sleep recorded in this range yet. It appears after your watch syncs to Google Health, and builds up each time you open the app.</p>
            ) : (
              <div className="grid animate-in gap-4 duration-500 fade-in">
                <div className="grid grid-cols-3 gap-3">
                  <Highlight label="Avg sleep" icon={Moon} accent="cyan" value={fmtSleep(averageOf(sleepNights, (n) => n.asleep) ?? 0)} sub={`${sleepNights.length} ${UNIT[bucket]}`} />
                  <Highlight label="Avg score" icon={Sparkles} accent="pink" value={String(averageOf(sleepNights, (n) => n.score) ?? "—")} sub="out of 100" />
                  <Highlight
                    label="Best night"
                    icon={Trophy}
                    accent="lime"
                    value={bestNight ? String(bestNight.score) : "—"}
                    sub={bestNight ? periodLabel(bestNight.day, bucket).replace("Week of ", "") : ""}
                  />
                </div>
                <SleepChart nights={sleepNights} bucket={bucket} />
              </div>
            )}
          </CardContent>
        </Card>
      )}

      {google?.connected && (
        <Card className="rounded-3xl">
          <CardContent className="grid grid-cols-[minmax(0,1fr)] gap-4">
            <div className="flex min-h-6 items-center justify-between gap-2">
              <SectionTitle>Steps{bucket === "day" ? "" : " (avg per day)"}</SectionTitle>
              {stepsOn && steps.change !== null && (
                <span
                  className={cn(
                    "flex items-center gap-1 rounded-full px-2.5 py-0.5 text-xs font-semibold",
                    steps.change >= 0 ? "bg-primary/15 text-primary" : "bg-chart-2/15 text-chart-2",
                  )}
                  title="Second half of the range compared with the first"
                >
                  {steps.change >= 0 ? <TrendingUp className="size-3.5" aria-hidden /> : <TrendingDown className="size-3.5" aria-hidden />}
                  {steps.change >= 0 ? "+" : ""}
                  {Math.round(steps.change * 100)}%
                </span>
              )}
            </div>
            {!google.steps ? (
              <p className="text-sm text-muted-foreground">
                <a href="/api/google-health/connect" className="underline underline-offset-4">
                  Reconnect Google Health
                </a>{" "}
                and allow activity to see your step trends here.
              </p>
            ) : !online ? (
              <p className="text-sm text-muted-foreground">Step trends need a connection. Today&apos;s steps are on the Today screen.</p>
            ) : stepsLoading || ((syncing || stepsBackfilling) && stepPeriods.length === 0) ? (
              <BarChartSkeleton />
            ) : stepPeriods.length === 0 ? (
              <p className="text-sm text-muted-foreground">No steps recorded in this range yet. They appear after your phone or watch syncs to Google Health.</p>
            ) : (
              <div className="grid animate-in gap-4 duration-500 fade-in">
                <div className="grid grid-cols-3 gap-3">
                  <Highlight label="Avg steps" icon={Footprints} accent="pink" value={fmt(steps.average)} sub={`over ${steps.recorded} days`} />
                  <Highlight
                    label="Goal days"
                    icon={Target}
                    accent="lime"
                    value={`${steps.goalDays}/${steps.recorded}`}
                    sub={steps.streak > 1 ? `${steps.streak}-day streak` : `${fmt(STEP_GOAL)}+ steps`}
                  />
                  <Highlight
                    label="Best day"
                    icon={Trophy}
                    accent="orange"
                    value={steps.best ? fmt(steps.best.steps) : "—"}
                    sub={steps.best ? periodLabel(steps.best.day, "day") : ""}
                  />
                </div>
                <StepsChart periods={stepPeriods} bucket={bucket} />
              </div>
            )}
          </CardContent>
        </Card>
      )}

      {pending ? (
        <HighlightsSkeleton />
      ) : (
        <section className="grid animate-in grid-cols-3 gap-3 duration-500 fade-in slide-in-from-bottom-2">
          <Highlight
            label="On target"
            icon={Target}
            accent="lime"
            value={view.activeCount ? `${view.onTarget}/${view.activeCount}` : "—"}
            sub={view.activeCount ? `${UNIT[bucket]} near goal` : "No data yet"}
          />
          <Highlight
            label="Peak intake"
            icon={Trophy}
            accent="orange"
            value={view.peak ? fmt(perDay(view.peak, view.peak.calories, bucket)) : "—"}
            sub={view.peak ? periodLabel(view.peak.bucket, bucket).replace("Week of ", "") : "No data yet"}
          />
          <Highlight
            label="Meals"
            icon={UtensilsCrossed}
            accent="pink"
            value={fmt(view.meals)}
            sub={view.logged ? `${fmt(view.meals / view.logged, 1)} per day` : "No data yet"}
          />
        </section>
      )}

      <section className="grid gap-4 lg:grid-cols-2">
        <Card className="rounded-3xl">
          <CardContent className="grid grid-cols-[minmax(0,1fr)] content-start gap-4">
            <SectionTitle>Macro balance</SectionTitle>
            {pending ? (
              <DonutSkeleton />
            ) : view.logged === 0 ? (
              <p className="text-sm text-muted-foreground">Log a few meals to see how your calories split between protein, carbs and fat.</p>
            ) : (
              <div className="flex items-center gap-5 animate-in duration-500 fade-in">
                <Donut
                  centre={fmt(view.avgKcal)}
                  caption="kcal / day"
                  slices={[
                    { label: "Protein", value: view.macroPct.protein, color: "var(--color-protein)" },
                    { label: "Carbs", value: view.macroPct.carbs, color: "var(--color-carbs)" },
                    { label: "Fat", value: view.macroPct.fat, color: "var(--color-fat)" },
                  ]}
                />
                <ul className="grid min-w-0 flex-1 gap-3">
                  {(
                    [
                      ["Protein", "protein", "bg-protein"],
                      ["Carbs", "carbs", "bg-carbs"],
                      ["Fat", "fat", "bg-fat"],
                    ] as const
                  ).map(([label, key, dot]) => (
                    <li key={key} className="flex items-center gap-2.5 text-sm">
                      <i className={cn("size-2.5 shrink-0 rounded-full", dot)} />
                      <span className="flex-1">{label}</span>
                      <span className="text-right">
                        <b className="block leading-tight">{Math.round(view.macroPct[key] * 100)}%</b>
                        <small className="text-xs text-muted-foreground">{fmt(view.avgMacroGrams[key])}g / day</small>
                      </span>
                    </li>
                  ))}
                </ul>
              </div>
            )}
          </CardContent>
        </Card>

        <Card className="rounded-3xl">
          <CardContent className="grid grid-cols-[minmax(0,1fr)] content-start gap-4">
            <div className="flex min-h-6 items-center justify-between">
              <SectionTitle>Weight trend</SectionTitle>
              {!pending && view.weightChange !== null && (
                <span
                  className={cn(
                    "rounded-full px-2.5 py-0.5 text-xs font-semibold",
                    view.weightChange <= 0 ? "bg-primary/15 text-primary" : "bg-chart-2/15 text-chart-2",
                  )}
                >
                  {view.weightChange > 0 ? "+" : ""}
                  {fmt(view.weightChange, 1)} kg
                </span>
              )}
            </div>
            {pending ? (
              <WeightChartSkeleton />
            ) : view.weighed.length === 0 ? (
              <p className="text-sm text-muted-foreground">No weigh-ins in this range. Log your weight from the Today screen.</p>
            ) : (
              <WeightLine
                kind={bucket}
                slots={rows.length}
                points={view.weighed.map(({ r, slot }) => ({ key: r.bucket, slot, value: r.avg_weight_kg!, title: periodLabel(r.bucket, bucket) }))}
                target={targetKg}
              />
            )}
          </CardContent>
        </Card>
      </section>

      {!pending && weightGoal && targetKg && currentKg ? (
        <WeightGoalProgress goal={weightGoal} startKg={startWeight ?? currentKg} currentKg={currentKg} targetKg={targetKg} plannedRate={profile?.weekly_rate_kg ?? null} trendRate={trendRate} />
      ) : !pending && weightGoal && !targetKg ? (
        <p className="rounded-2xl border border-dashed px-4 py-3 text-sm text-muted-foreground">
          Set a target weight in{" "}
          <a href="/profile?tab=targets" className="underline underline-offset-4">
            Profile
          </a>{" "}
          to track your progress here.
        </p>
      ) : null}

      <section className="grid grid-cols-2 gap-3 lg:gap-4">
        <Card className="rounded-3xl">
          <CardContent className="grid grid-cols-[minmax(0,1fr)] content-start gap-3">
            <SectionTitle>Burned</SectionTitle>
            {pending ? (
              <MiniCardSkeleton />
            ) : (
              <>
                <b className="font-heading text-3xl font-normal text-chart-2">
                  {fmt(view.burned)} <small className="font-sans text-xs text-muted-foreground">kcal</small>
                </b>
                <span className="h-4 text-xs leading-4 text-muted-foreground">{view.activeMin ? `${hours(view.activeMin)} active` : "No activity logged"}</span>
                <MiniBars values={rows.map((r) => r.burned_kcal)} from="from-chart-2/40" to="to-chart-2" />
              </>
            )}
          </CardContent>
        </Card>
        <Card className="rounded-3xl">
          <CardContent className="grid grid-cols-[minmax(0,1fr)] content-start gap-3">
            <SectionTitle>Water</SectionTitle>
            {pending ? (
              <MiniCardSkeleton />
            ) : (
              <>
                <b className="font-heading text-3xl font-normal text-chart-4">
                  {fmt(view.water / 1000, 1)} <small className="font-sans text-xs text-muted-foreground">L</small>
                </b>
                <span className="h-4 text-xs leading-4 text-muted-foreground">{view.water ? `about ${fmt(view.water / days)} ml a day` : "No water logged"}</span>
                <MiniBars values={rows.map((r) => r.water_ml)} from="from-chart-4/40" to="to-chart-4" />
              </>
            )}
          </CardContent>
        </Card>
      </section>

      <Card className="rounded-3xl">
        <CardContent className="grid grid-cols-[minmax(0,1fr)] gap-4">
          <SectionTitle>Breakdown{unit}</SectionTitle>
          {/* Phones: one card per period instead of a ten-column table that has to be scrolled sideways */}
          <ul className="grid gap-2 sm:hidden">
            {pending &&
              Array.from({ length: 5 }, (_, i) => <li key={i} aria-hidden className="h-[4.75rem] animate-pulse rounded-2xl bg-muted/60" />)}
            {!pending &&
              [...rows].reverse().map((r) => (
                <BreakdownRow key={r.bucket} r={r} bucket={bucket} goal={goal} steps={stepsByBucket.get(r.bucket) ?? null} showSteps={stepsOn} />
              ))}
          </ul>
          <div className="max-sm:hidden">
            <Table>
              <TableHeader>
                <TableRow>
                  {[...BREAKDOWN_HEADS.slice(0, 8), ...(stepsOn ? ["Steps"] : []), ...BREAKDOWN_HEADS.slice(8)].map((h, i) => (
                    <TableHead key={h} className={cn("text-xs tracking-wider text-muted-foreground uppercase", i === 0 && STICKY)}>
                      {h}
                    </TableHead>
                  ))}
                </TableRow>
              </TableHeader>
              <TableBody>
                {pending && <TableRowsSkeleton cols={stepsOn ? 11 : 10} />}
                {!pending &&
                  [...rows].reverse().map((r) => {
                    const empty = !r.days_logged && !r.burned_kcal && r.avg_weight_kg === null && !r.water_ml;
                    const over = perDay(r, r.calories, bucket) > goal * 1.1;
                    const stepCount = stepsByBucket.get(r.bucket);
                    return (
                      <TableRow key={r.bucket} className={cn(empty && "text-muted-foreground/50")}>
                        <TableCell className={STICKY}>{periodLabel(r.bucket, bucket)}</TableCell>
                        <TableCell>{r.days_logged}</TableCell>
                        <TableCell className={cn("font-semibold", over && "text-chart-3")}>{fmt(perDay(r, r.calories, bucket))}</TableCell>
                        <TableCell>{fmt(perDay(r, r.protein_g, bucket))}g</TableCell>
                        <TableCell>{fmt(perDay(r, r.carbs_g, bucket))}g</TableCell>
                        <TableCell>{fmt(perDay(r, r.fat_g, bucket))}g</TableCell>
                        <TableCell>{fmt(r.burned_kcal)}</TableCell>
                        <TableCell>{r.active_min} min</TableCell>
                        {stepsOn && <TableCell>{stepCount == null ? "—" : fmt(stepCount)}</TableCell>}
                        <TableCell>{fmt(r.water_ml / 1000, 1)} L</TableCell>
                        <TableCell>{r.avg_weight_kg === null ? "—" : `${fmt(r.avg_weight_kg, 1)} kg`}</TableCell>
                      </TableRow>
                    );
                  })}
              </TableBody>
            </Table>
          </div>
        </CardContent>
      </Card>
    </Page>
  );
}

const BREAKDOWN_HEADS = ["Period", "Days", "kcal", "Protein", "Carbs", "Fat", "Burned", "Active", "Water", "Weight"];

/** One period of the breakdown on a phone: calories against the goal up top, the rest as small chips. */
function BreakdownRow({ r, bucket, goal, steps, showSteps }: { r: SummaryRow; bucket: Bucket; goal: number; steps: number | null; showSteps: boolean }) {
  const kcal = perDay(r, r.calories, bucket);
  const empty = !r.days_logged && !r.burned_kcal && r.avg_weight_kg === null && !r.water_ml && !steps;
  const over = kcal > goal * 1.1;
  const near = kcal >= goal * 0.85 && !over;
  const chips = [
    r.days_logged ? `P ${fmt(perDay(r, r.protein_g, bucket))}g · C ${fmt(perDay(r, r.carbs_g, bucket))}g · F ${fmt(perDay(r, r.fat_g, bucket))}g` : null,
    r.burned_kcal ? `${fmt(r.burned_kcal)} burned` : null,
    showSteps && steps ? `${fmt(steps)} steps` : null,
    r.water_ml ? `${fmt(r.water_ml / 1000, 1)} L water` : null,
    r.avg_weight_kg !== null ? `${fmt(r.avg_weight_kg, 1)} kg` : null,
  ].filter(Boolean);
  const label = periodLabel(r.bucket, bucket).replace("Week of ", "Wk of ");
  const inner = (
    <>
      <div className="flex items-baseline justify-between gap-3">
        <span className="min-w-0 truncate text-sm font-semibold">{label}</span>
        <span className="shrink-0 text-xs text-muted-foreground">
          <b className={cn("font-heading text-lg font-normal text-foreground", over && "text-chart-3", near && "text-primary")}>{r.days_logged ? fmt(kcal) : "—"}</b> kcal
        </span>
      </div>
      <span className="h-1 overflow-hidden rounded-full bg-foreground/10">
        <span
          className={cn("block h-full rounded-full", over ? "bg-chart-3" : near ? "bg-primary" : "bg-chart-2")}
          style={{ width: `${Math.min((kcal / goal) * 100, 100)}%` }}
        />
      </span>
      {chips.length > 0 ? (
        <span className="flex flex-wrap gap-1.5">
          {chips.map((c) => (
            <span key={c} className="rounded-full bg-muted px-2 py-0.5 text-[0.7rem] text-muted-foreground">
              {c}
            </span>
          ))}
        </span>
      ) : (
        <span className="text-[0.7rem] text-muted-foreground">Nothing logged</span>
      )}
    </>
  );
  return (
    <li className={cn(empty && "opacity-50")}>
      {bucket === "day" && !empty ? (
        <Link href={`/dashboard?date=${r.bucket}`} className="grid gap-2 rounded-2xl border bg-card/60 p-3 transition-colors active:bg-muted">
          {inner}
        </Link>
      ) : (
        <div className="grid gap-2 rounded-2xl border bg-card/60 p-3">{inner}</div>
      )}
    </li>
  );
}
