import { MAX_BONUS_LEVEL } from "../../lib/helpers.js";

export const MAX_VISIBLE_NODES = 120;

export function indexChildren(members) {
  const children = new Map();
  for (const member of members) {
    const parentId = member.placement_id || member.referrer_id;
    if (!parentId) continue;
    if (!children.has(parentId)) children.set(parentId, []);
    children.get(parentId).push(member);
  }
  return children;
}

// maintenanceStatus only needs the latest valid redemption for each member.
export function indexLatestCodes(codes) {
  const latest = new Map();
  for (const code of codes) {
    if (!code.is_used || !code.used_by_member_id || !code.used_at) continue;
    const usedAt = new Date(code.used_at).getTime();
    if (!Number.isFinite(usedAt)) continue;
    const previous = latest.get(code.used_by_member_id);
    if (!previous || usedAt > new Date(previous[0].used_at).getTime()) {
      latest.set(code.used_by_member_id, [code]);
    }
  }
  return latest;
}

// Redeemed-code cycle: how many codes each member has redeemed themselves.
export function indexRedeemedCounts(codes) {
  const counts = new Map();
  for (const code of codes) {
    if (!code.is_used || !code.used_by_member_id) continue;
    counts.set(code.used_by_member_id, (counts.get(code.used_by_member_id) || 0) + 1);
  }
  return counts;
}

// Pairing rule applied to counts: an upline is credited with at most its own
// redeemed count from each downline (up to five levels), so this is the number
// of downline redemptions that actually count toward that upline's earnings.
export function indexEarnedFromDownlines(members, redeemedCountByMember, maxLevels = MAX_BONUS_LEVEL) {
  const byId = new Map(members.map(m => [m.id, m]));
  const earned = new Map();
  for (const member of members) {
    const downlineRedeemed = redeemedCountByMember.get(member.id) || 0;
    if (downlineRedeemed === 0) continue;
    const seen = new Set([member.id]);
    let current = member;
    for (let level = 0; level < maxLevels; level++) {
      const upline = current.referrer_id ? byId.get(current.referrer_id) : null;
      // Legacy/cyclic sponsor data must not loop forever.
      if (!upline || seen.has(upline.id)) break;
      seen.add(upline.id);
      const uplineRedeemed = redeemedCountByMember.get(upline.id) || 0;
      earned.set(upline.id, (earned.get(upline.id) || 0) + Math.min(downlineRedeemed, uplineRedeemed));
      current = upline;
    }
  }
  return earned;
}

// Breadth-first allocation keeps every nearby branch visible, with bounded DOM
// size even for very wide/deep networks. Re-rooting lets users explore the rest.
export function buildVisibleTree(member, childrenByParent, maxDepth, maxNodes = MAX_VISIBLE_NODES) {
  if (!member) return null;
  const root = { member, level: 0, children: [], hiddenCount: 0 };
  const queue = [root];
  const visited = new Set([member.id]);
  for (let i = 0; i < queue.length; i++) {
    const node = queue[i];
    const downlines = childrenByParent.get(node.member.id) || [];
    for (const child of downlines.slice(0, 8)) {
      // Invalid cyclic relationships must never recurse indefinitely.
      if (visited.has(child.id)) continue;
      if (node.level >= maxDepth || queue.length >= maxNodes) {
        node.hiddenCount++;
        continue;
      }
      visited.add(child.id);
      const next = { member: child, level: node.level + 1, children: [], hiddenCount: 0 };
      node.children.push(next);
      queue.push(next);
    }
  }
  return root;
}
