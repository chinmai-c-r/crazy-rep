"use client";

import { Camera, ChevronLeft, ChevronRight } from "lucide-react";
import Link from "next/link";
import { useEffect, useLayoutEffect, useMemo, useState } from "react";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { useOnline } from "@/lib/offline";
import { localDay, parseDay } from "@/lib/day";
import { useLogRange, useMeals, useProfile, useGoogleStatus, useGoogleSyncing, useSignedUrls, useSleepRange, useStepSync, useSteps, useWeights } from "@/lib/hooks";
import { cn } from "@/lib/utils";
import { napsOf, nightsOf } from "@/lib/sleep";
import { dayRange, sumNutrients } from "@/lib/nutrition";
import { MEAL_TYPES, type ActivityLog, type WaterLog } from "@/lib/types";
import { OfflineNote } from "../_components/OfflineBanner";
import { ActivityCard, WaterCard, WeightCard } from "../_components/BodyCards";
import InsightsCard from "../_components/InsightsCard";
import { ActivitySheet, WeightSheet } from "../_components/LogSheets";
import MacroRings from "../_components/MacroRings";
import { EmptyMeal, MealRow, MealSectionHeader } from "../_components/MealParts";
import MealSheet from "../_components/MealSheet";
import NutrientGrid from "../_components/NutrientGrid";
import { Page, PageHeader, SectionTitle } from "../_components/Page";
import Ring, { RingStats } from "../_components/Ring";
import { SleepPeek, SleepSheet } from "../_components/SleepViews";
import { GreetingSkeleton, MacrosCardSkeleton, MealRowSkeleton, RingCardSkeleton } from "../_components/Skeletons";

/** Cards rise a little as they replace their skeleton. No fade: fading from transparent would flash blank. */
const ENTER = "animate-in slide-in-from-bottom-2 fill-mode-both duration-500";
// Cards fill their grid cell, so neighbours match in height
const CELL = `${ENTER} [&>*]:h-full`;

export default function DashboardView() {
  const [date, setDate] = useState(() => parseDay(new URLSearchParams(window.location.search).get("date")) ?? new Date());
  // Coming back from logging a meal for an earlier day (?date=2026-11-06): show that day. Runs on every visit, since this page is kept alive.
  useLayoutEffect(() => {
    const linked = parseDay(new URLSearchParams(window.location.search).get("date"));
    // No ?date= means the Today tab: show today, even if an earlier visit (or yesterday's session) left another day selected
    // eslint-disable-next-line react-hooks/set-state-in-effect -- reading the URL on every visit
    setDate(linked ?? new Date());
  }, []);
  // Keep the address in step with the day shown, so a refresh doesn't jump back to a stale ?date=
  useEffect(() => {
    if (window.location.pathname !== "/dashboard") return;
    const day = localDay(date);
    const url = new URL(window.location.href);
    if (day === localDay(new Date())) url.searchParams.delete("date");
    else url.searchParams.set("date", day);
    if (url.href !== window.location.href) window.history.replaceState(window.history.state, "", url);
  }, [date]);
  const { start, end } = useMemo(() => dayRange(date), [date]);
  const { profile, loading: profileLoading, reload: reloadProfile } = useProfile();
  const online = useOnline();
  const { meals, loading, unavailable, error, setMeals } = useMeals(start, end);
  const activities = useLogRange<ActivityLog>("activity_logs", "performed_at", start, end);
  const steps = useSteps(localDay(date));
  const { steps: showSteps, problems } = useStepSync();
  const google = useGoogleStatus();
  const syncing = useGoogleSyncing();
  const { rows: sleepRows, loading: sleepLoading } = useSleepRange(localDay(new Date(date.getFullYear(), date.getMonth(), date.getDate() - 8)), localDay(date));
  const fromGoogle = Boolean(google?.steps);
  const sleepDay = localDay(date);
  const sleepNights = useMemo(() => nightsOf(sleepRows), [sleepRows]);
  const sleepNaps = useMemo(() => napsOf(sleepRows, sleepDay), [sleepRows, sleepDay]);
  const [sleepOpen, setSleepOpen] = useState(false);
  const water = useLogRange<WaterLog>("water_logs", "logged_at", start, end);
  const { weights, loading: weightsLoading, reload: reloadWeights } = useWeights(14);
  const [sheet, setSheet] = useState<"activity" | "weight" | null>(null);
  const urls = useSignedUrls(meals.map((m) => m.image_path));
  const [openId, setOpenId] = useState<string | null>(null);

  // Totals and goals need both the day's meals and the profile
  const booting = loading || profileLoading;
  const totals = useMemo(() => sumNutrients(meals), [meals]);
  const burned = activities.rows.reduce((s, a) => s + Number(a.calories_burned), 0);
  const open = meals.find((m) => m.id === openId) ?? null;
  const isToday = dayRange(new Date()).start === start;

  const shift = (days: number) =>
    setDate((d) => {
      const n = new Date(d);
      n.setDate(n.getDate() + days);
      return n;
    });

  const h = new Date().getHours();
  const greeting = h < 12 ? "Good morning" : h < 18 ? "Good afternoon" : "Good evening";

  return (
    <Page>
      <PageHeader
        eyebrow={profileLoading ? <GreetingSkeleton /> : `${greeting}${profile?.display_name ? `, ${profile.display_name}` : ""}`}
        title={isToday ? "Today" : date.toLocaleDateString(undefined, { weekday: "long", month: "short", day: "numeric" })}
      >
        <div className="flex gap-1.5">
          <Button variant="outline" size="icon-lg" className="size-11 rounded-xl" onClick={() => shift(-1)} aria-label="Previous day" disabled={!online}>
            <ChevronLeft />
          </Button>
          {!isToday && (
            <Button variant="outline" className="h-11 rounded-xl px-4" onClick={() => setDate(new Date())} disabled={!online}>
              Today
            </Button>
          )}
          <Button variant="outline" size="icon-lg" className="size-11 rounded-xl" onClick={() => shift(1)} disabled={isToday || !online} aria-label="Next day">
            <ChevronRight />
          </Button>
        </div>
      </PageHeader>

      <section className={cn("grid gap-4", google?.connected ? "lg:grid-cols-[minmax(0,460px)_minmax(0,1fr)]" : "lg:grid-cols-[320px_1fr]")}>
        {booting ? (
          <RingCardSkeleton />
        ) : (
        <Card className={`relative items-center justify-center gap-4 rounded-3xl py-8 ${ENTER}`}>
          <div aria-hidden className="pointer-events-none absolute inset-x-0 -top-20 h-64 bg-[radial-gradient(closest-side,rgb(var(--primary-rgb)/0.09),transparent)]" />
          {/* With Google Health connected, the sleep summary sits beside the ring; it taps open to the full night */}
          <div className="flex w-full items-center justify-center gap-3 px-4 sm:gap-6">
            <Ring value={totals.calories} goal={profile?.calorie_goal ?? 2000} compact={Boolean(google?.connected)} />
            {google?.connected && <SleepPeek nights={sleepNights} naps={sleepNaps} day={sleepDay} access={Boolean(google.sleep)} problem={problems.sleep} loading={sleepLoading || syncing} onOpen={() => setSleepOpen(true)} />}
          </div>
          <RingStats burned={burned} net={totals.calories - burned} meals={meals.length} steps={steps} showSteps={showSteps} />
        </Card>
        )}
        {booting ? (
          <MacrosCardSkeleton />
        ) : (
        <Card className={`rounded-3xl ${ENTER}`} style={{ animationDelay: "80ms" }}>
          <CardContent className="grid gap-4">
            <SectionTitle>Macros</SectionTitle>
            <MacroRings totals={totals} goals={{ protein: profile?.protein_goal_g, carbs: profile?.carbs_goal_g, fat: profile?.fat_goal_g }} />
            <NutrientGrid totals={totals} />
          </CardContent>
        </Card>
        )}
      </section>

      {unavailable && <OfflineNote>This day isn&apos;t saved on your device. Connect to the internet to see it.</OfflineNote>}

      {error && online && (
        <Alert variant="destructive">
          <AlertDescription>{error}</AlertDescription>
        </Alert>
      )}

      <section className="grid gap-4 lg:grid-cols-2 lg:gap-5">
        {MEAL_TYPES.map((t) => {
          const list = meals.filter((m) => m.meal_type === t.value);
          const kcal = list.reduce((s, m) => s + Number(m.calories), 0);
          return (
            <div key={t.value} className={`grid content-start gap-2 ${ENTER}`} style={{ animationDelay: `${160 + MEAL_TYPES.indexOf(t) * 60}ms` }}>
              <MealSectionHeader icon={t.icon} label={t.label} kcal={kcal} loading={loading} />
              {loading ? (
                <MealRowSkeleton icon={t.icon} />
              ) : list.length ? (
                <ul className="grid gap-2">
                  {list.map((m, i) => (
                    <MealRow key={m.id} meal={m} index={i} url={m.image_path ? urls[m.image_path] : undefined} onOpen={() => setOpenId(m.id)} />
                  ))}
                </ul>
              ) : (
                <EmptyMeal href={`/scan?type=${t.value}${isToday ? "" : `&date=${localDay(date)}`}`} icon={t.icon} label={t.label} disabled={!online} />
              )}
            </div>
          );
        })}
      </section>

      {isToday && online && <InsightsCard />}

      {/* With Google Health the day's activity and sleep come from it (read-only); without it, activity is logged here */}
      <section className="grid gap-4 lg:grid-cols-3">
        <div className={CELL}>
          <ActivityCard
            activities={activities.rows}
            loading={activities.loading}
            steps={steps}
            fromGoogle={fromGoogle}
            onAdd={() => setSheet("activity")}
            onDeleted={(id) => activities.setRows((rs) => rs.filter((r) => r.id !== id))}
          />
        </div>
        <div className={CELL} style={{ animationDelay: "60ms" }}>
          <WaterCard
            logs={water.rows}
            loading={water.loading || profileLoading}
            goal={profile?.water_goal_ml ?? 2500}
            day={date}
            onAdded={(row) => water.setRows((rs) => [row, ...rs])}
            onRemoved={(id) => water.setRows((rs) => rs.filter((r) => r.id !== id))}
          />
        </div>
        <div className={CELL} style={{ animationDelay: "120ms" }}>
          <WeightCard weights={weights} loading={weightsLoading} onAdd={() => setSheet("weight")} />
        </div>
      </section>

      <SleepSheet open={sleepOpen} onOpenChange={setSleepOpen} nights={sleepNights} naps={sleepNaps} day={sleepDay} />
      <ActivitySheet
        open={sheet === "activity"}
        onOpenChange={(o) => setSheet(o ? "activity" : null)}
        day={date}
        weightKg={profile?.weight_kg}
        onSaved={(row) => activities.setRows((rs) => [row, ...rs])}
      />
      <WeightSheet
        open={sheet === "weight"}
        onOpenChange={(o) => setSheet(o ? "weight" : null)}
        day={date}
        lastWeight={weights[0]?.weight_kg ?? profile?.weight_kg}
        onSaved={() => {
          reloadWeights();
          reloadProfile();
        }}
      />

      {online && (
        <Button asChild size="xl" className="fixed right-8 bottom-8 z-40 hidden shadow-[0_10px_40px_rgb(var(--primary-rgb)/0.35)] lg:inline-flex">
          <Link href={isToday ? "/scan" : `/scan?date=${localDay(date)}`}>
            <Camera /> Log meal
          </Link>
        </Button>
      )}

      <MealSheet
        meal={open}
        imageUrl={open?.image_path ? urls[open.image_path] : undefined}
        onClose={() => setOpenId(null)}
        onChange={(u) => setMeals((ms) => ms.map((m) => (m.id === u.id ? u : m)))}
        onDelete={(id) => setMeals((ms) => ms.filter((m) => m.id !== id))}
        onAdd={(m) => setMeals((ms) => [m, ...ms].sort((a, b) => b.eaten_at.localeCompare(a.eaten_at)))}
      />
    </Page>
  );
}
