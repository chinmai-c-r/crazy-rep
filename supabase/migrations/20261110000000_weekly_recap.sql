-- ─────────────────────────────────────────────────────────────
-- Sunday recap: one push a week with the week's numbers. It rides on the hourly reminder job and the same
-- push subscriptions, so no new schedule is needed. On by default for anyone who has reminders on.
-- ─────────────────────────────────────────────────────────────
alter table public.reminder_settings
  add column if not exists weekly_recap boolean not null default true,
  -- The local date the last recap went out, so nobody gets it twice in a day. Written by the server only.
  add column if not exists last_recap date;
