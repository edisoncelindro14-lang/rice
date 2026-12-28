import test from "node:test";
import assert from "node:assert/strict";
import {
  SLOT_CYCLE_MS,
  SLOT_LEVELS,
  SLOT_CAPACITY,
  cycleWindow,
  compareRedemptions,
  buildSlots,
  heapLevel,
  msUntilReset,
  formatRaceTime,
  formatPicoseconds,
} from "./speedGenealogy.js";

const HOUR = 60 * 60 * 1000;
const NOW = Date.UTC(2026, 11, 28, 6, 30, 0); // inside the 06:00-07:00 cycle

function row(overrides) {
  const id = overrides.id || String(overrides.redeem_seq || Math.random());
  return {
    id,
    code: "CODE",
    redeemed_by_member_id: id,
    redeemed_by_username: id,
    redeemed_at: new Date(NOW).toISOString(),
    redeem_seq: null,
    ...overrides,
  };
}

test("cycleWindow aligns to the top of the hour", () => {
  const window = cycleWindow(NOW);
  assert.equal(window.start, Date.UTC(2026, 11, 28, 6, 0, 0));
  assert.equal(window.end, Date.UTC(2026, 11, 28, 7, 0, 0));
  assert.equal(cycleWindow(Date.UTC(2026, 11, 28, 6, 59, 59, 999)).start, window.start);
  assert.equal(msUntilReset(NOW), 30 * 60 * 1000);
});

test("the database sequence decides first click, not the device timestamp", () => {
  const a = row({ id: "a", redeem_seq: 5, redeemed_at: new Date(NOW + 5000).toISOString() });
  const b = row({ id: "b", redeem_seq: 7, redeemed_at: new Date(NOW + 3000).toISOString() });
  assert.ok(compareRedemptions(a, b) < 0);

  const slots = buildSlots([
    b,
    a,
    row({ id: "c", redeem_seq: 8, redeemed_by_member_id: "c", redeemed_by_username: "c" }),
  ], NOW);
  assert.deepEqual(slots.map((slot) => slot.memberId), ["a", "b", "c"]);
  assert.equal(slots[0].rank, 1);
  assert.equal(slots[0].parentRank, null);
});

test("a member keeps only their first redemption in the cycle", () => {
  const slots = buildSlots([
    row({ id: "first", redeem_seq: 3, redeemed_by_member_id: "a" }),
    row({ id: "second", redeem_seq: 9, redeemed_by_member_id: "a" }),
    row({ id: "other", redeem_seq: 4, redeemed_by_member_id: "b" }),
  ], NOW);
  assert.equal(slots.length, 2);
  assert.equal(slots[0].memberId, "a");
  assert.equal(slots[0].rank, 1);
});

test("redemptions outside the current hour are not on the board", () => {
  const slots = buildSlots([
    row({ id: "old", redeem_seq: 1, redeemed_by_member_id: "old", redeemed_at: new Date(NOW - 31 * 60 * 1000).toISOString() }),
    row({ id: "new", redeem_seq: 2, redeemed_by_member_id: "new", redeemed_at: new Date(NOW + 1000).toISOString() }),
    row({ id: "future", redeem_seq: 3, redeemed_by_member_id: "future", redeemed_at: new Date(NOW + HOUR).toISOString() }),
  ], NOW);
  assert.deepEqual(slots.map((slot) => slot.memberId), ["new"]);
});

test("legacy rows without a sequence fall back to their timestamp", () => {
  const early = row({ id: "early", redeemed_at: new Date(NOW - 10 * 60 * 1000).toISOString() });
  const late = row({ id: "late", redeemed_at: new Date(NOW - 1 * 60 * 1000).toISOString() });
  assert.deepEqual(buildSlots([late, early], NOW).map((slot) => slot.memberId), ["early", "late"]);
});

test("legacy rows and sequenced rows compare by their timestamps", () => {
  const legacy = row({ id: "legacy", redeem_seq: null, redeemed_at: new Date(NOW - 1000).toISOString() });
  const sequenced = row({ id: "sequenced", redeem_seq: 99, redeemed_at: new Date(NOW - 2000).toISOString() });
  assert.deepEqual(buildSlots([legacy, sequenced], NOW).map((slot) => slot.memberId), ["sequenced", "legacy"]);
});

test("slots fill an 8-wide genealogy breadth-first", () => {
  assert.equal(heapLevel(1), 0);
  assert.equal(heapLevel(2), 1);
  assert.equal(heapLevel(9), 1);
  assert.equal(heapLevel(10), 2);
  assert.equal(heapLevel(73), 2);
  assert.equal(heapLevel(74), 3);

  const rows = Array.from({ length: 10 }, (_, index) => row({
    id: `m${index + 1}`,
    redeem_seq: index + 1,
    redeemed_by_member_id: `m${index + 1}`,
    redeemed_by_username: `m${index + 1}`,
  }));
  const slots = buildSlots(rows.reverse(), NOW);
  assert.equal(slots.length, 10);
  assert.equal(slots[8].rank, 9);
  assert.equal(slots[8].parentRank, 1);
  assert.equal(slots[8].level, 1);
  assert.equal(slots[9].rank, 10);
  assert.equal(slots[9].parentRank, 2);
  assert.equal(slots[9].level, 2);
});

test("the race tree stops at the 5th level of downlines", () => {
  assert.equal(SLOT_LEVELS, 5);
  assert.equal(SLOT_CAPACITY, 1 + 8 + 64 + 512 + 4096 + 32768);
  assert.equal(heapLevel(SLOT_CAPACITY), 5);
  assert.equal(heapLevel(SLOT_CAPACITY + 1), 5);
  // Level 4 holds ranks 586-4681 and level 5 runs to the end of the tree.
  assert.equal(heapLevel(4681), 4);
  assert.equal(heapLevel(4682), 5);

  const rows = Array.from({ length: SLOT_CAPACITY + 2 }, (_, index) => row({
    id: `m${index + 1}`,
    redeem_seq: index + 1,
    redeemed_by_member_id: `m${index + 1}`,
  }));
  const slots = buildSlots(rows, NOW);
  assert.equal(slots[SLOT_CAPACITY - 1].placed, true);
  assert.equal(slots[SLOT_CAPACITY - 1].level, 5);
  assert.equal(slots[SLOT_CAPACITY].placed, false);
  assert.equal(slots[SLOT_CAPACITY].parentRank, null);
});

test("race time keeps the stored microsecond fraction", () => {
  assert.equal(formatRaceTime("2026-12-28T06:00:05.123456"), "06:00:05.123456");
  assert.equal(formatRaceTime("2026-12-28T06:00:05"), "06:00:05.000000");
  assert.equal(formatRaceTime("not-a-date"), "—");
});

test("picosecond clock separates two clicks inside the same microsecond", () => {
  const shared = "2026-12-28T06:00:05.123456Z";
  const first = row({ id: "first", redeem_seq: 41, redeemed_by_member_id: "a", redeemed_by_username: "a", redeemed_at: shared });
  const second = row({ id: "second", redeem_seq: 42, redeemed_by_member_id: "b", redeemed_by_username: "b", redeemed_at: shared });
  const slots = buildSlots([second, first], NOW);

  assert.deepEqual(slots.map((slot) => slot.memberId), ["a", "b"]);
  assert.equal(slots[1].racePicoseconds - slots[0].racePicoseconds, 1n);
  assert.ok(formatPicoseconds(slots[0].racePicoseconds).endsWith("123456000000"));
  assert.ok(formatPicoseconds(slots[1].racePicoseconds).endsWith("123456000001"));
  assert.match(formatPicoseconds(slots[0].racePicoseconds), /^\d{2}:\d{2}:\d{2}\.\d{12}$/);
});

test("cycle length is one hour", () => {
  assert.equal(SLOT_CYCLE_MS, HOUR);
});
