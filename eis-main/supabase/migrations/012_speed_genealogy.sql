-- Hourly Speed Genealogy: redemptions must keep a strict first-click order.
-- nextval() runs inside Postgres, so two clicks in the same microsecond still
-- get an unambiguous first/second slot. Existing rows keep a null sequence and
-- fall back to their stored timestamp in the UI.

create sequence if not exists public.code_redemption_race_seq;

alter table public.code_redemption_history
  add column if not exists redeem_seq bigint;

create index if not exists idx_code_redemption_cycle
  on public.code_redemption_history (redeemed_at desc, redeem_seq desc);

-- The server clock owns the hourly cycle, regardless of a member's device clock.
create or replace function public.stamp_redemption_race()
returns trigger
language plpgsql
as $$
begin
  new.redeemed_at := clock_timestamp();
  new.redeem_seq := nextval('public.code_redemption_race_seq');
  return new;
end $$;

drop trigger if exists trg_redemption_race on public.code_redemption_history;
create trigger trg_redemption_race
  before insert on public.code_redemption_history
  for each row execute function public.stamp_redemption_race();

grant usage, select on sequence public.code_redemption_race_seq to anon;

-- PostgREST caches the table shape; expose the new column without a restart.
notify pgrst, 'reload schema';
