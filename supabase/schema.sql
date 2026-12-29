-- drinq's database, in the same Supabase project as traq and jim.
-- Logins (auth.users) are shared by all apps; each app keeps its tables in its
-- own schema. Usernames and sign-up approval are traq's.
-- The drinks themselves aren't in here: they're a file (data/drinks.json).
--
-- Run all of this in Supabase → SQL Editor (safe to run again). Then add "drinq"
-- to Settings → Data API → Exposed schemas (next to traq and jim), so the app
-- can reach these tables.

create schema if not exists drinq;
grant usage on schema drinq to anon, authenticated, service_role;
alter default privileges in schema drinq grant all on tables to service_role;
alter default privileges in schema drinq grant all on functions to service_role;
alter default privileges in schema drinq grant all on sequences to service_role;

-- ---------- Settings: each account's own ----------
-- { "accent": "rose", "unit": "ml", "parts": false, "hand": "right", "favourites": ["sarti-spritz"],
--   "favouriteSort": "custom", "favouriteOrder": ["sarti-spritz"] }

create table if not exists drinq.user_settings (
  user_id uuid primary key default auth.uid() references auth.users (id) on delete cascade,
  settings jsonb not null default '{}'::jsonb,
  updated_at timestamptz not null default now()
);

grant select, insert, update on drinq.user_settings to authenticated;

alter table drinq.user_settings enable row level security;

drop policy if exists "Own settings" on drinq.user_settings;
create policy "Own settings" on drinq.user_settings
  for all to authenticated
  using ((select auth.uid()) = user_id)
  with check ((select auth.uid()) = user_id);

notify pgrst, 'reload schema';
