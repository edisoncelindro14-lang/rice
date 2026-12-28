// Hourly Speed Genealogy derived from code redemptions.
// The first redemption to reach the database in each hourly cycle owns the top
// slot; later redemptions fill the next slots. The board resets at the top of
// every hour, so all slots are open again and the fastest click wins.
import { MAX_BONUS_LEVEL } from "./helpers.js";

export const SLOT_CYCLE_MS = 60 * 60 * 1000;
export const SLOT_FANOUT = 8; // matches the 8-downline limit of the member tree
// The program's genealogy pays down to the 5th level of downlines, so the race
// board has the same depth: 1 upline + 8 + 64 + 512 + 4096 + 32768 slots.
export const SLOT_LEVELS = MAX_BONUS_LEVEL;
export const SLOT_CAPACITY = Array.from({ length: SLOT_LEVELS + 1 }, (_, level) => SLOT_FANOUT ** level)
  .reduce((total, count) => total + count, 0);

export function cycleWindow(now = Date.now()) {
  const start = Math.floor(now / SLOT_CYCLE_MS) * SLOT_CYCLE_MS;
  return { start, end: start + SLOT_CYCLE_MS };
}

function redemptionTime(row) {
  const time = new Date(row.redeemed_at).getTime();
  return Number.isFinite(time) ? time : 0;
}

// Postgres stores timestamps at microsecond resolution, so a picosecond clock is
// built from two parts: the server timestamp down to microseconds, plus the
// insert order inside that microsecond. The sequence is the real first-click
// authority, so the sub-microsecond digits are its position, not a guess.
const PS_PER_MICROSECOND = 1000000n;
const PS_PER_SECOND = 1000000000000n;

function microsecondKey(row) {
  const fraction = String(row.redeemed_at || "").match(/\.(\d+)/);
  const micros = fraction ? fraction[1].padEnd(6, "0").slice(0, 6) : "000000";
  return `${redemptionTime(row)}:${micros}`;
}

function epochMicroseconds(row) {
  const time = redemptionTime(row);
  const date = new Date(time);
  const fraction = String(row.redeemed_at || "").match(/\.(\d+)/);
  const micros = fraction ? fraction[1].padEnd(6, "0").slice(0, 6) : "000000";
  const millis = BigInt(String(date.getUTCMilliseconds()).padStart(3, "0") + "000");
  return BigInt(time) * 1000n + (BigInt(micros) - millis);
}

// Full epoch time in picoseconds: microseconds from the server clock plus the
// redemption's position inside that microsecond (0-999999 ps).
export function picosecondTick(row, offsetWithinMicrosecond = 0) {
  if (!Number.isFinite(redemptionTime(row)) || redemptionTime(row) <= 0) return null;
  return epochMicroseconds(row) * PS_PER_MICROSECOND + BigInt(offsetWithinMicrosecond);
}

export function formatPicoseconds(ps) {
  if (ps === null || ps === undefined) return "—";
  const value = typeof ps === "bigint" ? ps : BigInt(Math.round(Number(ps)));
  const seconds = value / PS_PER_SECOND;
  const fraction = value % PS_PER_SECOND;
  const date = new Date(Number(seconds) * 1000);
  if (Number.isNaN(date.getTime())) return "—";
  const pad = (part, length = 2) => String(part).padStart(length, "0");
  return `${pad(date.getHours())}:${pad(date.getMinutes())}:${pad(date.getSeconds())}.${pad(fraction, 12)}`;
}

function sequenceValue(row) {
  if (row?.redeem_seq === null || row?.redeem_seq === undefined || row?.redeem_seq === "") return null;
  const value = Number(row.redeem_seq);
  return Number.isFinite(value) ? value : null;
}

// Postgres assigns redeem_seq with nextval() inside the insert, so two clicks
// that share a millisecond still get a strict first/second order. Legacy rows
// without a sequence fall back to the server timestamp.
export function compareRedemptions(a, b) {
  const seqA = sequenceValue(a);
  const seqB = sequenceValue(b);
  if (seqA !== null && seqB !== null && seqA !== seqB) return seqA - seqB;
  const timeA = redemptionTime(a);
  const timeB = redemptionTime(b);
  if (timeA !== timeB) return timeA - timeB;
  return String(a.id || "").localeCompare(String(b.id || ""));
}

// Breadth-first arrangement in an 8-ary heap: slot 1 is the top upline,
// slots 2-9 are its direct downlines, slots 10-73 are level 2, and so on, up to
// the 5th level of downlines — the same shape as the member genealogy.
export function heapLevel(rank) {
  let level = 0;
  let first = 1;
  let count = 1;
  while (rank >= first + count && level < SLOT_LEVELS) {
    first += count;
    count *= SLOT_FANOUT;
    level++;
  }
  return level;
}

export function buildSlots(history = [], now = Date.now()) {
  const { start, end } = cycleWindow(now);
  const firstByMember = new Map();
  for (const row of history) {
    if (!row || !row.redeemed_by_member_id) continue;
    const time = redemptionTime(row);
    if (time < start || time >= end) continue;
    const current = firstByMember.get(row.redeemed_by_member_id);
    if (!current || compareRedemptions(row, current) < 0) {
      firstByMember.set(row.redeemed_by_member_id, row);
    }
  }

  const ordered = [...firstByMember.values()].sort(compareRedemptions);
  const seenInMicrosecond = new Map();

  return ordered.map((row, index) => {
    const rank = index + 1;
    // Slots past the 5th level have no genealogy position, so they wait rather
    // than being squeezed into the tree.
    const placed = rank <= SLOT_CAPACITY;
    // Two clicks can share a microsecond; the sequence puts them in order inside it.
    const microKey = microsecondKey(row);
    const offset = seenInMicrosecond.get(microKey) || 0;
    seenInMicrosecond.set(microKey, offset + 1);
    return {
      rank,
      placed,
      level: heapLevel(rank),
      parentRank: rank === 1 || !placed ? null : Math.floor((rank - 2) / SLOT_FANOUT) + 1,
      memberId: row.redeemed_by_member_id,
      username: row.redeemed_by_username || "Member",
      code: row.code,
      redeemedAt: row.redeemed_at,
      redeemSeq: sequenceValue(row),
      racePicoseconds: picosecondTick(row, offset),
    };
  });
}

export function msUntilReset(now = Date.now()) {
  return cycleWindow(now).end - now;
}

// HH:MM:SS plus the microsecond fraction Postgres stores, so the visible order
// matches the sequence tiebreak even inside one second.
export function formatRaceTime(iso) {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return "—";
  const pad = (value) => String(value).padStart(2, "0");
  const fraction = String(iso).match(/\.(\d+)/);
  const micros = fraction ? fraction[1].padEnd(6, "0").slice(0, 6) : "000000";
  return `${pad(date.getHours())}:${pad(date.getMinutes())}:${pad(date.getSeconds())}.${micros}`;
}

export function cycleLabel(startMs) {
  const start = new Date(startMs);
  const end = new Date(startMs + SLOT_CYCLE_MS);
  const time = (date) => date.toLocaleTimeString("en-US", { hour: "numeric", minute: "2-digit" });
  const day = start.toLocaleDateString("en-US", { month: "short", day: "numeric" });
  return `${day}, ${time(start)} – ${time(end)}`;
}
