-- drinq's database, in the same Supabase project as traq and jim.
-- Logins (auth.users) are shared by all apps; each app keeps its tables in its
-- own schema. Usernames and sign-up approval are traq's.
-- The drinks everyone sees aren't in here: they're a file (data/drinks.json).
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

-- ---------- Your own drinks ----------
-- Only you see yours. drink: { "name", "about", "ingredients", "steps", "garnish",
-- "glass", "method", "color", "tint", "liquor", "abv", "created" } (own-drinks.js)
-- photo: made small by the app, null for a drawn one. Kept in here, so it's as
-- private as the drink.

create table if not exists drinq.own_drinks (
  id uuid primary key,
  user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  drink jsonb not null,
  photo text,
  updated_at timestamptz not null default now(),
  constraint own_drinks_photo check (photo like 'data:image/jpeg;base64,%' and length(photo) <= 1500000),
  constraint own_drinks_size check (length(drink::text) <= 50000)
);

create index if not exists own_drinks_user on drinq.own_drinks (user_id);

grant select, insert, update, delete on drinq.own_drinks to authenticated;

alter table drinq.own_drinks enable row level security;

drop policy if exists "Own drinks" on drinq.own_drinks;
create policy "Own drinks" on drinq.own_drinks
  for all to authenticated
  using ((select auth.uid()) = user_id)
  with check ((select auth.uid()) = user_id);

notify pgrst, 'reload schema';
