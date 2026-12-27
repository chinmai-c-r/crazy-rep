import type { SupabaseClient } from "@supabase/supabase-js";
import { recapMessage, weeklyRecap, type DayTotals } from "./insights";
import { localTime, recapDue, type ReminderSettings } from "./reminders";
import type { Sender } from "./reminders-run";

type Row = ReminderSettings & { user_id: string };

const DAY_MS = 86_400_000;

/** The seven local days ending at `today`, oldest first. */
const lastDays = (today: string, n = 7) => Array.from({ length: n }, (_, i) => new Date(Date.parse(`${today}T00:00:00Z`) - (n - 1 - i) * DAY_MS).toISOString().slice(0, 10));

/**
 * Sends the Sunday recap to everyone it's due for (Sunday evening in their own timezone, once a week).
 * Takes the database client and the sender so it can be tested without either.
 */
export async function sendDueRecaps(admin: SupabaseClient, now: Date, send: Sender) {
  const { data: settings, error } = await admin.from("reminder_settings").select("*").eq("enabled", true);
  if (error) throw new Error(error.message);
  const due = ((settings ?? []) as Row[]).filter((s) => recapDue(s, now));
  if (!due.length) return { due: 0, sent: 0, removed: 0 };

  const ids = due.map((d) => d.user_id);
  const since = new Date(now.getTime() - 9 * DAY_MS).toISOString();
  const [{ data: meals }, { data: weights }, { data: profiles }, { data: subs }] = await Promise.all([
    admin.from("meals").select("user_id, eaten_at, calories, protein_g, fiber_g, sodium_mg").in("user_id", ids).gte("eaten_at", since),
    admin.from("weight_logs").select("user_id, logged_on, weight_kg").in("user_id", ids).gte("logged_on", since.slice(0, 10)),
    admin.from("profiles").select("id, calorie_goal, protein_goal_g").in("id", ids),
    admin.from("push_subscriptions").select("id, user_id, endpoint, p256dh, auth").in("user_id", ids),
  ]);

  let sent = 0;
  const gone: string[] = [];
  for (const s of due) {
    const { date: today } = localTime(now, s.timezone);
    // Claim the week before sending, so an overlapping run can't send it twice
    await admin.from("reminder_settings").update({ last_recap: today }).eq("user_id", s.user_id);

    const profile = profiles?.find((p) => p.id === s.user_id);
    const devices = (subs ?? []).filter((d) => d.user_id === s.user_id);
    if (!profile || !devices.length) continue;

    const days: DayTotals[] = lastDays(today).map((day) => ({ day, calories: 0, protein_g: 0, fiber_g: 0, sodium_mg: 0, logged: false, weight_kg: null }));
    for (const m of (meals ?? []).filter((m) => m.user_id === s.user_id)) {
      const d = days.find((x) => x.day === localTime(m.eaten_at, s.timezone).date);
      if (!d) continue;
      d.logged = true;
      d.calories += Number(m.calories) || 0;
      d.protein_g += Number(m.protein_g) || 0;
      d.fiber_g += Number(m.fiber_g) || 0;
      d.sodium_mg += Number(m.sodium_mg) || 0;
    }
    for (const w of (weights ?? []).filter((w) => w.user_id === s.user_id)) {
      const d = days.find((x) => x.day === w.logged_on);
      if (d) d.weight_kg = Number(w.weight_kg);
    }

    const message = { ...recapMessage(weeklyRecap(days, profile), profile), url: "/history", tag: "weekly-recap" };
    const results = await Promise.all(devices.map((d) => send(d, message)));
    results.forEach((r, i) => {
      if (r === "sent") sent++;
      if (r === "gone") gone.push(devices[i].id);
    });
  }

  if (gone.length) await admin.from("push_subscriptions").delete().in("id", gone);
  return { due: due.length, sent, removed: gone.length };
}
