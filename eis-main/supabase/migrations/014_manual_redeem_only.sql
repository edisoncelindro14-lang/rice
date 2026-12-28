-- Codes are redeemed only when a member clicks Redeem (or a store redeems for them).
-- Nothing may redeem a code on its own: the hourly Speed Genealogy board ranks the
-- first *clicks* of the hour, so an automatic redemption would take a slot nobody
-- clicked and consume a code the member never chose.
--
-- This removes the daily server-side auto-redeem added in 010_auto_redeem_server.sql:
-- the pg_cron job is unscheduled, run_auto_redeem() becomes a no-op, and the setting
-- that showed the Auto-Redeem panel is turned off. Safe to run more than once.

do $$
begin
  if exists (select 1 from pg_extension where extname = 'pg_cron') then
    begin
      perform cron.unschedule('auto-redeem');
    exception when others then
      raise notice 'auto-redeem job not scheduled: %', sqlerrm;
    end;
  end if;
end $$;

create or replace function public.run_auto_redeem() returns int
language sql as $$ select 0 $$;

insert into public.system_settings (setting_key, setting_value)
values ('auto_redeem_enabled', 'false')
on conflict (setting_key) do update set setting_value = 'false';

notify pgrst, 'reload schema';
