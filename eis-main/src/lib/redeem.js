import { supabase } from "./supabase";
import { maintenanceStatus, LEVEL_CONFIG, MAX_BONUS_LEVEL, pairingBonusAllowed } from "./helpers";

// Redeem a maintenance code directly (used by CodeCabinet shortcut + Dashboard)
export async function redeemCode(codeRecord, currentMember, allMembers, allCodes) {
  if (codeRecord.assigned_username && codeRecord.assigned_username !== currentMember.username) {
    throw new Error(`This code is assigned to @${codeRecord.assigned_username}`);
  }

  // Mark code as used
  const writes = [supabase
    .from("maintenance_codes")
    .update({
      is_used: true,
      used_by_member_id: currentMember.id,
      used_at: new Date().toISOString(),
    })
    .eq("id", codeRecord.id)];

  // Record transaction for the user
  writes.push(supabase.from("transactions").insert({
    member_id: currentMember.id,
    type: "maintenance_code",
    amount: 0,
    description: `Redeemed maintenance code: ${codeRecord.code}`,
    status: "completed",
  }));

  // Record in code_redemption_history (for both store and user)
  writes.push(supabase.from("code_redemption_history").insert({
    code_id: codeRecord.id,
    code: codeRecord.code,
    redeemed_by_member_id: currentMember.id,
    redeemed_by_username: currentMember.username,
    store_member_id: codeRecord.generated_by_store_id || null,
    redeemed_at: new Date().toISOString(),
    status: "completed",
  }));

  // Fetch fresh data so upline maintenance status is accurate
  // Supabase resolves with { error } instead of throwing, so an unsaved
  // redemption must be reported instead of claimed as successful.
  const writeResults = await Promise.all(writes);
  const failedWrite = writeResults.find(r => r && r.error);
  if (failedWrite) throw new Error(failedWrite.error.message || "The redemption could not be saved");
  const [{ data: freshMembers }, { data: freshCodes }] = await Promise.all([
    supabase.from("members").select("*"),
    supabase.from("maintenance_codes").select("*"),
  ]);

  const freshMember = (freshMembers || allMembers).find(m => m.id === currentMember.id);
  if (freshMember && freshMember.status !== "approved") {
    return { message: "Code redeemed. You must be placed under an upline before commissions are distributed." };
  }

  await distributeUplineBonuses(currentMember, freshMembers || allMembers, freshCodes || allCodes, codeRecord);
  return { message: "Code redeemed successfully! Upline bonuses distributed." };
}

// Redeem a code on behalf of a specific member (used by Admin and Store)
export async function redeemCodeForMember(codeRecord, member, allMembers, allCodes) {
  if (codeRecord.assigned_username && codeRecord.assigned_username !== member.username) {
    throw new Error(`This code is assigned to @${codeRecord.assigned_username}`);
  }

  const writes = [supabase
    .from("maintenance_codes")
    .update({
      is_used: true,
      used_by_member_id: member.id,
      used_at: new Date().toISOString(),
    })
    .eq("id", codeRecord.id)];

  writes.push(supabase.from("transactions").insert({
    member_id: member.id,
    type: "maintenance_code",
    amount: 0,
    description: `Redeemed maintenance code: ${codeRecord.code}`,
    status: "completed",
  }));

  writes.push(supabase.from("code_redemption_history").insert({
    code_id: codeRecord.id,
    code: codeRecord.code,
    redeemed_by_member_id: member.id,
    redeemed_by_username: member.username,
    store_member_id: codeRecord.generated_by_store_id || null,
    redeemed_at: new Date().toISOString(),
    status: "completed",
  }));

  // Supabase resolves with { error } instead of throwing, so an unsaved
  // redemption must be reported instead of claimed as successful.
  const writeResults = await Promise.all(writes);
  const failedWrite = writeResults.find(r => r && r.error);
  if (failedWrite) throw new Error(failedWrite.error.message || "The redemption could not be saved");
  const [{ data: freshMembers }, { data: freshCodes }] = await Promise.all([
    supabase.from("members").select("*"),
    supabase.from("maintenance_codes").select("*"),
  ]);
  const allM = freshMembers || allMembers;
  const allC = freshCodes || allCodes;

  const freshMember = allM.find(m => m.id === member.id);
  if (freshMember && freshMember.status !== "approved") {
    return { message: "Code redeemed. Member must be placed under an upline before commissions are distributed." };
  }

  await distributeUplineBonuses(member, allM, allC, codeRecord);
  return { message: "Code redeemed successfully! Upline bonuses distributed." };
}

async function distributeUplineBonuses(member, allMembers, allCodes, codeRecord) {
  const canEarn = (m) => {
    if (!m || m.status !== "approved") return false;
    const status = maintenanceStatus(m, allCodes);
    return status.isGreen;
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
  if (chain.length === 0) return;

  // Pairing rule: each upline earns from this downline's redemptions only up to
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

  const bonusWrites = [];
  for (const { upline, level } of chain) {
    if (!canEarn(upline)) continue;
    if (!pairingBonusAllowed(upline.id, earnedFromDownline[upline.id], allCodes)) continue;
    const bonus = LEVEL_CONFIG.find(l => l.level === level)?.bonus_amount || 0;
    if (bonus > 0) {
      bonusWrites.push(supabase.from("transactions").insert({
        member_id: upline.id,
        type: "referral_bonus",
        amount: bonus,
        bonus_level: level,
        description: `Level ${level} bonus from ${member.username}`,
        status: "completed",
        from_member_id: member.id,
      }));
    }
  }
  await Promise.all(bonusWrites);
}
