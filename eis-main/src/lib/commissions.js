import { supabase } from "./supabase";
import { maintenanceStatus, LEVEL_CONFIG, MAX_BONUS_LEVEL, pairingBonusAllowed } from "./helpers";

/**
 * Distribute upline commissions when a member is placed.
 * If the member already redeemed a maintenance code while in the lobby,
 * all uplines (referrer chain, up to 5 levels) receive their level bonus
 * at the moment of placement.
 *
 * @param {object} member       - The member being placed (must have referrer_id set)
 * @param {array}  allMembers   - All members (freshly fetched)
 * @param {array}  allCodes     - All maintenance codes (freshly fetched)
 * @returns {number}            - Number of bonuses distributed
 */
export async function distributePlacementCommissions(member, allMembers, allCodes) {
  if (!member || !member.referrer_id) return 0;

  // Check if the member has redeemed at least one maintenance code
  const hasRedeemed = (allCodes || []).some(
    c => c.is_used && c.used_by_member_id === member.id && c.used_at
  );
  if (!hasRedeemed) return 0;

  const canEarn = (m) => {
    if (!m || m.status !== "approved") return false;
    return maintenanceStatus(m, allCodes).isGreen;
  };

  // Upline chain, level 1 through MAX_BONUS_LEVEL
  const chain = [];
  let current = member;
  for (let level = 1; level <= MAX_BONUS_LEVEL; level++) {
    const upline = allMembers.find(m => m.id === current.referrer_id);
    if (!upline) break;
    chain.push({ upline, level });
    current = upline;
  }
  if (chain.length === 0) return 0;

  // Pairing rule: each upline earns from this member's redemptions only up to
  // the number of codes that upline has redeemed themselves.
  const { data: earnedRows } = await supabase
    .from("transactions")
    .select("member_id")
    .eq("type", "referral_bonus")
    .eq("from_member_id", member.id)
    .in("member_id", chain.map(c => c.upline.id));
  const earnedFromDownline = {};
  (earnedRows || []).forEach(t => {
    earnedFromDownline[t.member_id] = (earnedFromDownline[t.member_id] || 0) + 1;
  });

  let distributed = 0;
  for (const { upline, level } of chain) {
    if (canEarn(upline) && pairingBonusAllowed(upline.id, earnedFromDownline[upline.id], allCodes)) {
      const bonus = LEVEL_CONFIG.find(l => l.level === level)?.bonus_amount || 0;
      if (bonus > 0) {
        await supabase.from("transactions").insert({
          member_id: upline.id,
          type: "referral_bonus",
          amount: bonus,
          bonus_level: level,
          description: `Level ${level} bonus from ${member.username}`,
          status: "completed",
          from_member_id: member.id,
        });
        distributed++;
      }
    }
  }

  return distributed;
}
