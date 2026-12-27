import test from "node:test";
import assert from "node:assert/strict";
import { pairingBonusAllowed } from "./helpers.js";

// Codes redeemed by a member, shaped like maintenance_codes rows.
function redeemedCodes(memberId, count) {
  return Array.from({ length: count }, (_, i) => ({
    id: `${memberId}-c${i}`,
    is_used: true,
    used_by_member_id: memberId,
  }));
}

test("upline redeemed 8 codes earns from a downline's first 8 redemptions only", () => {
  const codes = redeemedCodes("upline", 8);
  // Bonuses already paid from that downline: 0..7 are allowed, 8 is not.
  for (let earned = 0; earned < 8; earned++) {
    assert.equal(pairingBonusAllowed("upline", earned, codes), true, `earned ${earned}`);
  }
  assert.equal(pairingBonusAllowed("upline", 8, codes), false);
  assert.equal(pairingBonusAllowed("upline", 9, codes), false);
});

test("a ninth redemption pays nothing until the upline redeems a ninth code", () => {
  assert.equal(pairingBonusAllowed("upline", 8, redeemedCodes("upline", 8)), false);
  assert.equal(pairingBonusAllowed("upline", 8, redeemedCodes("upline", 9)), true);
});

test("an upline with no redeemed codes earns nothing from downlines", () => {
  assert.equal(pairingBonusAllowed("upline", 0, redeemedCodes("upline", 0)), false);
});

test("each downline is paired separately against the upline's own count", () => {
  const codes = redeemedCodes("upline", 8);
  // Same upline, 8 bonuses from downline A and 8 more from downline B: both allowed
  // because the pairing count is per downline, not pooled.
  assert.equal(pairingBonusAllowed("upline", 7, codes), true);
  assert.equal(pairingBonusAllowed("upline", 8, codes), false);
});

test("codes redeemed by other members do not count toward the upline's pairing", () => {
  const codes = [...redeemedCodes("someone-else", 20), ...redeemedCodes("upline", 2)];
  assert.equal(pairingBonusAllowed("upline", 1, codes), true);
  assert.equal(pairingBonusAllowed("upline", 2, codes), false);
});
