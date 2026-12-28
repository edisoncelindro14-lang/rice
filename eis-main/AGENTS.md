# Base44 Dev Environment — Mamlakah

## Stack
React 18 + Vite 6 frontend. Backend is the external Supabase project (ref: mtfrvdccubwqdnmnudyu), which is now reachable. A local Postgres + PostgREST stack is also available as a fallback.

## Run
`docker compose -f docker-compose.base44.yml up -d` — starts:
- **db** (postgres:16-alpine) — local database with schema + seed data
- **migrations** (one-shot) — runs `supabase/migrations/000_local_init.sql` on first boot
- **api** (postgrest/postgrest:v12.2.3) — REST API at `/rest/v1/` (Supabase-compatible)
- **proxy** (nginx:alpine) — strips `/rest/v1/` prefix, adds CORS headers, exposed on port 8000
- **web** (node:22) — Vite dev server on host port 3000, bind-mounted with live reload

## Local DB credentials
- Admin login: username `admin`, password `admin123`
- Postgres: user `postgres`, password `postgres`, db `postgres`

## How it works
The app's `src/lib/supabase.js` creates a Supabase client pointing at `VITE_SUPABASE_URL`.

**Currently using the local PostgREST stack** — the real Supabase project is missing the `placement_id` column on the `members` table, which the "Place Here" lobby button needs. The `web` service `environment:` section in `docker-compose.base44.yml` overrides `VITE_SUPABASE_URL` and `VITE_SUPABASE_ANON_KEY` to point at the local PostgREST stack. Fresh local volumes seed only the development admin; a real member snapshot is not automatically imported. Never infer large-network performance from the default one-member fixture.

**Vercel placement setup:** Vercel does not apply SQL migrations. Run `supabase/migrations/005_genealogy_placement.sql` in the SQL Editor of the Supabase project used by Vercel; it adds `placement_id` and reloads the REST schema cache. Do not replace placement with `referrer_id`: the sponsor must be preserved.

**Tree interaction:** Canvas pointer capture must exclude interactive controls, otherwise it redirects the "Place Here" click to the canvas. Keep filtered tree arrays memoized so timer ticks do not remount tree nodes during a pointer gesture.

**To switch back to the real Supabase:** run migration `005_genealogy_placement.sql` (or the SQL below followed by `notify pgrst, 'reload schema'`) on the Supabase dashboard SQL editor, then remove the two override lines from the `web` service `environment:` section:
```sql
alter table public.members add column if not exists placement_id uuid references public.members(id) on delete set null;
create index if not exists idx_members_placement on public.members(placement_id);
```

**If the external Supabase becomes unreachable again:** add `VITE_SUPABASE_URL=https://8000-${BASE44_PUBLIC_HOST_SUFFIX}` and a valid PostgREST JWT as `VITE_SUPABASE_ANON_KEY` to the `web` service `environment:` section in `docker-compose.base44.yml` to fall back to the local PostgREST stack.

## Speed Genealogy (hourly redemption slots)
- Members have separate Wallet, History, and Speed Genealogy tabs. The board is derived from `code_redemption_history`, not a separate slot table.
- `supabase/migrations/012_speed_genealogy.sql` adds `redeem_seq` (a Postgres sequence assigned on insert) and a trigger that stamps `redeemed_at` with the server clock. Apply it to the Supabase project used by Vercel too; without it the UI falls back to millisecond timestamps and can tie.
- The hourly cycle is aligned to the top of the hour. Slot 1 is the first redemption to reach the database, slots 2-9 are its downlines, slots 10-73 are level 2, and so on (8-way heap, matching the 8-downline limit). The tree has the program's depth: `SLOT_LEVELS` = `MAX_BONUS_LEVEL` (5) downline levels, so capacity is 1+8+64+512+4096+32768 = 37449 slots. A redemption past capacity keeps its rank but is marked `placed: false` and is listed as waiting rather than squeezed into the tree. The page renders the first three levels in full (73 slots) so each upline visibly holds its 8 downlines.
- Slot logic lives in `src/lib/speedGenealogy.js`; run its tests with `docker compose -f docker-compose.base44.yml exec -T web node --test src/lib/speedGenealogy.test.js`.
- The Speed Genealogy page polls `code_redemption_history` every 5 seconds and keeps a one-second reset countdown.
- `redeemCode`/`redeemCodeForMember` throw when a write returns an error. Supabase resolves with `{ error }` instead of rejecting, so ignoring the result reported a failed redemption as successful.
- The board fetches only the current hour (`$gte`/`$lt` on `redeemed_at`, oldest first) through the range filters in `useTable`, and reads it page by page (`pageSize: 1000`, up to 10000 rows). Never go back to a bare `select *` on that table, and never to a single capped request: the API returns at most 1000 rows, and an hour with more redemptions than that silently dropped the newest ones (including a member who had just redeemed) off the board.
- A large network also exceeds the 1000-row cap on `members`, so the signed-in member is not always in the list `useTable("members")` returns. `useCurrentMember` falls back to fetching that member's own record by id; without it the board and other pages reported "Please login" to members outside the returned page.
- The local PostgREST runs with `PGRST_DB_MAX_ROWS=1000` to match Supabase, so a truncating query fails in development too.
- The board's empty state names the newest redemption in the table (`Last redemption recorded: …`, or `No redemptions have been recorded yet.`), and `useTable` returns `error`, so a failed request shows a message instead of an empty board. That line is how a quiet hour is told apart from redemptions that were never saved — a board that stays empty while the line shows a recent redemption means the hour filter is wrong, not the data.
- `supabase/migrations/013_redemption_history_access.sql` makes the history table and the app's anon access explicit (grants plus a permissive policy). Apply it to the Supabase project used by Vercel when the board and My History stay empty while codes are being redeemed: the dashboard's "Enable RLS" toggle adds no policy, so the app's anon key silently loses insert and select on that table while the redemption still marks the code used.
- Redemption is click-only. `supabase/migrations/014_manual_redeem_only.sql` unschedules the pg_cron job, turns `run_auto_redeem()` into a no-op and sets `auto_redeem_enabled` to `false`; the Auto-Redeem panel and the admin schedule card are gone and the local compose no longer runs a scheduler service. Apply 014 to the Supabase project used by Vercel too: an automatic redemption takes a Speed Genealogy slot nobody clicked and consumes a code the member never chose.
- Slot times are shown as a 12-digit picosecond race clock. Postgres only stores microseconds, so the digits below the microsecond come from the redemption's position inside that microsecond (the `redeem_seq` order), never from the device clock. `picosecondTick`/`formatPicoseconds` in `src/lib/speedGenealogy.js` build it; `buildSlots` assigns `racePicoseconds` per slot.

## Sponsor transfer invariants
- Admin sponsor changes call `change_member_sponsor` from migration `011_change_member_sponsor.sql`; apply it manually to the Supabase project used by Vercel (after migration 005). The local compose migration job applies it automatically. A frontend deploy alone is insufficient.
- A downline/new-sponsor interchange promotes the selected sponsor into the moving member's old position before attaching the member underneath it. Check both referral and effective placement chains, including indirect descendants. Never split this into independent browser-side updates: the database transaction prevents half-swaps and stale count increments.
- Regression test: `docker compose -f docker-compose.base44.yml exec -T db psql -U postgres -v ON_ERROR_STOP=1 < supabase/tests/change_member_sponsor.sql`. Fixtures and the intentional late-failure trigger are rolled back. Coverage includes ten reversals, different sponsor/placement parents, indirect and legacy cycles, exact counters, subtree levels, idempotency, and atomic failure.

## Verify
- `curl -sf http://localhost:3000/` returns the landing page HTML
- Login at `/MemberLogin` with member credentials from the local DB (e.g. `Ceferinoarizobal` / `M12345678`) → navigates to `/Dashboard`
- The "Place Here" button on the Genealogy/Tree page works: it opens a modal, places the lobby member, and they appear in the tree
