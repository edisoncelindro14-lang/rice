-- Speed Genealogy and My History both read code_redemption_history, and every
-- redemption writes a row to it. Supabase's dashboard "Enable RLS" button turns
-- row level security on without adding a policy, which silently rejects the app's
-- anon key: the redemption still marks the code used, but no history row is saved,
-- so the hourly board and My History stay empty.
--
-- This migration makes the table and the app's access to it explicit, the same way
-- 001_init_schema.sql does for the other tables. Safe to run more than once.

create table if not exists public.code_redemption_history (
  id uuid primary key default gen_random_uuid(),
  code_id uuid references public.maintenance_codes(id) on delete set null,
  code text not null,
  redeemed_by_member_id uuid references public.members(id) on delete cascade,
  redeemed_by_username text,
  store_member_id uuid references public.members(id) on delete set null,
  redeemed_at timestamptz default now(),
  status text default 'completed'
);

grant select, insert, update, delete on public.code_redemption_history to anon;

-- Supabase has the authenticated role; the local PostgREST stack does not.
do $$
begin
  if exists (select 1 from pg_roles where rolname = 'authenticated') then
    grant select, insert, update, delete on public.code_redemption_history to authenticated;
  end if;
end $$;

alter table public.code_redemption_history enable row level security;

drop policy if exists "allow_all_code_redemption_history" on public.code_redemption_history;
create policy "allow_all_code_redemption_history" on public.code_redemption_history
  for all using (true) with check (true);

notify pgrst, 'reload schema';
