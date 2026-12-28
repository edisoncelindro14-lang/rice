import React, { useMemo } from "react";
import { Link } from "react-router-dom";
import { motion } from "framer-motion";
import { History as HistoryIcon, ArrowRight, Archive, Timer, Trophy, Zap } from "lucide-react";
import { useTable, useCurrentMember } from "../lib/useData";
import { formatRaceTime, cycleLabel, cycleWindow, buildSlots, compareRedemptions } from "../lib/speedGenealogy";
import { Button, Badge } from "./ui";

export default function History() {
  const { data: members = [] } = useTable("members");
  const { data: history = [] } = useTable("code_redemption_history");
  const { currentMember } = useCurrentMember(members);

  const myRedemptions = useMemo(() => {
    if (!currentMember) return [];
    return history
      .filter(row => row.redeemed_by_member_id === currentMember.id)
      .sort(compareRedemptions)
      .reverse();
  }, [history, currentMember]);

  // Group by hourly cycle and read the slot this member earned in each one.
  const groups = useMemo(() => {
    if (!currentMember) return [];
    const historyByCycle = new Map();
    for (const row of history) {
      const time = new Date(row.redeemed_at).getTime();
      if (!Number.isFinite(time)) continue;
      const { start } = cycleWindow(time);
      if (!historyByCycle.has(start)) historyByCycle.set(start, []);
      historyByCycle.get(start).push(row);
    }
    const myByCycle = new Map();
    for (const row of myRedemptions) {
      const time = new Date(row.redeemed_at).getTime();
      if (!Number.isFinite(time)) continue;
      const { start } = cycleWindow(time);
      if (!myByCycle.has(start)) myByCycle.set(start, []);
      myByCycle.get(start).push(row);
    }
    return [...myByCycle.entries()]
      .sort((a, b) => b[0] - a[0])
      .map(([start, rows]) => {
        const slots = buildSlots(historyByCycle.get(start) || [], start);
        const slot = slots.find(s => s.memberId === currentMember.id);
        return { start, rows, slot };
      });
  }, [myRedemptions, history, currentMember]);

  if (!currentMember) {
    return (
      <div className="min-h-screen flex items-center justify-center p-6">
        <motion.div initial={{ opacity: 0, y: 20 }} animate={{ opacity: 1, y: 0 }} className="text-center max-w-md">
          <div className="w-20 h-20 bg-gradient-to-br from-violet-500 to-purple-600 rounded-3xl mx-auto mb-6 flex items-center justify-center">
            <HistoryIcon className="w-10 h-10 text-white" />
          </div>
          <h1 className="text-3xl font-bold text-gray-900 mb-3">History</h1>
          <p className="text-gray-600 mb-6">Please login to view your redeemed codes.</p>
          <Link to="/MemberLogin">
            <Button className="bg-orange-500 hover:bg-orange-600 text-white text-lg px-8 py-6">Login <ArrowRight className="ml-2 w-5 h-5" /></Button>
          </Link>
        </motion.div>
      </div>
    );
  }

  const currentCycle = cycleWindow(Date.now());
  const currentSlot = buildSlots(history, currentCycle.start).find(s => s.memberId === currentMember.id);
  const bestRank = groups.reduce((best, group) => (group.slot && (!best || group.slot.rank < best) ? group.slot.rank : best), null);

  return (
    <div className="max-w-5xl mx-auto px-4 sm:px-6 py-8">
      <motion.div initial={{ opacity: 0, y: -20 }} animate={{ opacity: 1, y: 0 }} className="mb-8 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
        <div className="flex items-center gap-3">
          <div className="p-3 bg-gradient-to-br from-violet-500 to-purple-600 rounded-2xl">
            <HistoryIcon className="w-6 h-6 text-white" />
          </div>
          <div>
            <h1 className="text-3xl font-bold text-gray-900">History</h1>
            <p className="text-gray-500">Every code you redeemed, with the slot it earned</p>
          </div>
        </div>
        <div className="flex flex-wrap gap-2">
          <Link to="/CodeCabinet"><Button variant="outline"><Archive className="w-4 h-4" /> Code Cabinet</Button></Link>
          <Link to="/SpeedGenealogy"><Button className="bg-emerald-600 hover:bg-emerald-700 text-white"><Zap className="w-4 h-4" /> Speed Genealogy</Button></Link>
        </div>
      </motion.div>

      <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 mb-6">
        <div className="bg-white rounded-2xl shadow border border-gray-100 p-5">
          <p className="text-sm text-gray-500">Codes Redeemed</p>
          <p className="text-3xl font-bold text-gray-900 mt-1">{myRedemptions.length}</p>
        </div>
        <div className="bg-white rounded-2xl shadow border border-gray-100 p-5">
          <p className="text-sm text-gray-500 flex items-center gap-1"><Timer className="w-4 h-4 text-blue-500" /> This Hour's Slot</p>
          <p className="text-3xl font-bold text-gray-900 mt-1">{currentSlot ? `#${currentSlot.rank}` : "—"}</p>
        </div>
        <div className="bg-white rounded-2xl shadow border border-gray-100 p-5">
          <p className="text-sm text-gray-500 flex items-center gap-1"><Trophy className="w-4 h-4 text-amber-500" /> Best Slot</p>
          <p className="text-3xl font-bold text-gray-900 mt-1">{bestRank ? `#${bestRank}` : "—"}</p>
        </div>
      </div>

      {groups.length === 0 ? (
        <div className="bg-white rounded-3xl shadow-lg border border-gray-100 p-12 text-center">
          <Archive className="w-12 h-12 text-gray-300 mx-auto mb-3" />
          <p className="text-gray-500">No redeemed codes yet. Redeem a code in your Code Cabinet to start your history.</p>
        </div>
      ) : (
        <div className="space-y-4">
          {groups.map(group => (
            <motion.div key={group.start} initial={{ opacity: 0, y: 10 }} animate={{ opacity: 1, y: 0 }} className="bg-white rounded-3xl shadow-lg border border-gray-100 overflow-hidden">
              <div className="px-6 py-4 border-b border-gray-100 flex items-center justify-between gap-3 flex-wrap">
                <div>
                  <h2 className="font-bold text-gray-900">{cycleLabel(group.start)}</h2>
                  <p className="text-xs text-gray-400">Hourly slot cycle</p>
                </div>
                {group.slot && (
                  <Badge className={group.slot.rank === 1 ? "bg-amber-100 text-amber-700" : "bg-blue-100 text-blue-700"}>
                    {group.slot.rank === 1 ? "Top slot" : `Slot #${group.slot.rank}`}
                  </Badge>
                )}
              </div>
              <div className="divide-y divide-gray-50">
                {group.rows.map(row => {
                  const store = members.find(m => m.id === row.store_member_id);
                  return (
                    <div key={row.id} className="px-6 py-4 flex items-center justify-between gap-3">
                      <div className="min-w-0">
                        <p className="font-mono font-bold text-gray-800 truncate">{row.code}</p>
                        <p className="text-xs text-gray-400 mt-0.5">
                          Redeemed {formatRaceTime(row.redeemed_at)}
                          {store ? ` · from @${store.username}` : ""}
                        </p>
                      </div>
                      <Badge className="bg-green-100 text-green-700 flex-shrink-0">{row.status || "completed"}</Badge>
                    </div>
                  );
                })}
              </div>
            </motion.div>
          ))}
        </div>
      )}
    </div>
  );
}
