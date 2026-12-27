-- ─────────────────────────────────────────────────────────────
-- AI-written daily insight: one row per user per local day, made the first time they open Today.
-- Written only by the server (service key); users can read their own. `input_hash` says which numbers it was
-- written from, so it is only rewritten when those change, and `generations` caps rewrites per day.
-- ─────────────────────────────────────────────────────────────
create table public.daily_insights (
  user_id     uuid not null references auth.users (id) on delete cascade,
  day         date not null,
  payload     jsonb not null,
  input_hash  text not null,
  generations int  not null default 1,
  updated_at  timestamptz not null default now(),
  primary key (user_id, day)
);

alter table public.daily_insights enable row level security;
create policy "insights: read own" on public.daily_insights for select using ((select auth.uid()) = user_id);
