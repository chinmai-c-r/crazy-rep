"use client";

import { motion, useReducedMotion } from "framer-motion";
import { Check } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { fmt } from "@/lib/nutrition";
import { movingAverage } from "@/lib/sleep";
import { STEP_GOAL, stepsToKm, type StepPeriod } from "@/lib/steps";
import { cn } from "@/lib/utils";
import { visibleLabels } from "./charts";

const EASE = [0.16, 1, 0.3, 1] as const;
type Bucket = "day" | "week" | "month";

const label = (day: string, bucket: Bucket, count: number) => {
  const d = new Date(`${day}T00:00`);
  if (bucket === "day") return count <= 7 ? d.toLocaleDateString(undefined, { weekday: "short" }) : `${d.getDate()}`;
  if (bucket === "week") return d.toLocaleDateString(undefined, { month: "short", day: "numeric" });
  return d.toLocaleDateString(undefined, { month: "short", year: "2-digit" });
};
const title = (day: string, bucket: Bucket) => {
  const d = new Date(`${day}T00:00`);
  if (bucket === "day") return d.toLocaleDateString(undefined, { weekday: "short", month: "short", day: "numeric" });
  if (bucket === "week") return `Week of ${d.toLocaleDateString(undefined, { month: "short", day: "numeric" })}`;
  return d.toLocaleDateString(undefined, { month: "long", year: "numeric" });
};

/**
 * Steps as bars against the daily goal, with a glowing rolling average over them. Bars that reach the goal light up.
 * One bar is always selected (the latest, or whichever you tap or drag across) and its numbers sit underneath.
 */
export default function StepsChart({ periods, bucket }: { periods: StepPeriod[]; bucket: Bucket }) {
  const reduce = useReducedMotion() ?? false;
  const [picked, setPicked] = useState<number | null>(null);
  const plot = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState(320);
  useEffect(() => {
    const el = plot.current;
    if (!el) return;
    const ro = new ResizeObserver(([entry]) => setWidth(entry.contentRect.width));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  const max = Math.max(STEP_GOAL * 1.25, ...periods.map((p) => p.steps));
  const index = Math.min(picked ?? periods.length - 1, periods.length - 1);
  const sel = periods[index];
  const shown = visibleLabels(periods.map((p) => label(p.day, bucket, periods.length)), width);
  const avg = movingAverage(periods.map((p) => p.steps), bucket === "day" ? 7 : 3);
  const line = avg.map((v, i) => `${((i + 0.5) / periods.length) * 100},${100 - (v / max) * 100}`).join(" ");

  // Drag a finger across the bars to scrub through them, like a stocks chart
  const scrub = (clientX: number) => {
    const el = plot.current;
    if (!el || !periods.length) return;
    const box = el.getBoundingClientRect();
    const i = Math.floor(((clientX - box.left) / box.width) * periods.length);
    setPicked(Math.max(0, Math.min(periods.length - 1, i)));
  };

  return (
    <div className="grid gap-3">
      <div
        ref={plot}
        className="relative h-44 touch-pan-y select-none lg:h-56"
        onPointerDown={(e) => e.pointerType !== "mouse" && scrub(e.clientX)}
        onPointerMove={(e) => e.pointerType !== "mouse" && e.buttons && scrub(e.clientX)}
      >
        <div aria-hidden className="absolute inset-x-0 border-t border-dashed border-foreground/25" style={{ bottom: `${(STEP_GOAL / max) * 100}%` }}>
          <span className="absolute -top-4 left-0 text-[0.6rem] text-muted-foreground">{fmt(STEP_GOAL / 1000)}k goal</span>
        </div>

        <div className="absolute inset-0 flex items-end gap-[3px]">
          {periods.map((p, i) => {
            const on = i === index;
            const hit = p.steps >= STEP_GOAL;
            return (
              <button
                key={p.day}
                type="button"
                onClick={() => setPicked(i)}
                aria-label={`${title(p.day, bucket)}: ${fmt(p.steps)} steps${bucket === "day" ? "" : " a day on average"}`}
                aria-pressed={on}
                className="group flex h-full min-w-0 flex-1 flex-col justify-end outline-none"
              >
                <motion.span
                  className={cn(
                    "block w-full origin-bottom rounded-t-md bg-gradient-to-t transition-opacity",
                    hit ? "from-primary/50 to-primary" : "from-chart-3/40 to-chart-2/80",
                    on ? "opacity-100 shadow-[0_0_16px_-2px] shadow-chart-2/60" : "opacity-55 group-hover:opacity-90 group-focus-visible:opacity-90",
                  )}
                  style={{ height: `${Math.max((p.steps / max) * 100, 1.5)}%` }}
                  initial={reduce ? false : { scaleY: 0 }}
                  animate={{ scaleY: 1 }}
                  transition={{ duration: 0.8, ease: EASE, delay: Math.min(i * 0.015, 0.5) }}
                />
              </button>
            );
          })}
        </div>

        {periods.length >= 3 && (
          <svg viewBox="0 0 100 100" preserveAspectRatio="none" className="pointer-events-none absolute inset-0 size-full overflow-visible" aria-hidden>
            <defs>
              <linearGradient id="steps-avg" x1="0" x2="1" y1="0" y2="0">
                <stop offset="0" stopColor="var(--chart-3)" />
                <stop offset="1" stopColor="var(--primary)" />
              </linearGradient>
            </defs>
            <motion.polyline
              points={line}
              fill="none"
              stroke="url(#steps-avg)"
              strokeWidth="2.5"
              strokeLinecap="round"
              strokeLinejoin="round"
              vectorEffect="non-scaling-stroke"
              className="drop-shadow-[0_0_6px_var(--chart-3)]"
              // Fades in: animating its length breaks a non-scaling stroke into dashes
              initial={reduce ? false : { opacity: 0 }}
              animate={{ opacity: 1 }}
              transition={{ duration: 1, ease: EASE, delay: 0.5 }}
            />
          </svg>
        )}
      </div>

      <div className="flex gap-[3px]" aria-hidden>
        {periods.map((p, i) => (
          <span key={p.day} className={cn("min-w-0 flex-1 text-center text-[0.65rem] text-muted-foreground", i === index && "font-semibold text-foreground")}>
            {shown.has(i) ? label(p.day, bucket, periods.length) : ""}
          </span>
        ))}
      </div>

      {sel && (
        <div className="grid gap-2 rounded-2xl bg-muted/50 p-3 max-sm:rounded-none max-sm:bg-transparent max-sm:p-0" aria-live="polite">
          <div className="flex flex-wrap items-baseline justify-between gap-2">
            <span className="text-sm font-semibold">{title(sel.day, bucket)}</span>
            <span
              className={cn(
                "flex items-center gap-1 rounded-full px-2 py-0.5 text-xs font-semibold",
                sel.steps >= STEP_GOAL ? "bg-primary/15 text-primary" : "bg-chart-2/15 text-chart-2",
              )}
            >
              {sel.steps >= STEP_GOAL && <Check className="size-3" aria-hidden />}
              {Math.round((sel.steps / STEP_GOAL) * 100)}% of goal
            </span>
          </div>
          <p className="flex items-baseline gap-2">
            <b className="font-heading text-3xl leading-none font-normal">{fmt(sel.steps)}</b>
            <span className="text-xs text-muted-foreground">
              steps{bucket === "day" ? "" : " a day on average"} · about {fmt(stepsToKm(sel.steps), 1)} km
            </span>
          </p>
          {bucket !== "day" && (
            <ul className="flex flex-wrap gap-x-4 gap-y-1 text-xs text-muted-foreground">
              <li>
                <b className="text-foreground">{sel.goalDays}</b> of {sel.days} days at goal
              </li>
              <li>
                Best day <b className="text-foreground">{fmt(sel.best)}</b>
              </li>
            </ul>
          )}
        </div>
      )}
    </div>
  );
}
