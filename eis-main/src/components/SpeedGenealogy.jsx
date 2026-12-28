import React, { useEffect, useMemo, useState } from "react";
import { Link } from "react-router-dom";
import { motion } from "framer-motion";
import { Zap, Crown, Timer, ArrowRight, Trophy, Users, RefreshCw, Archive } from "lucide-react";
import { useTable, useCurrentMember } from "../lib/useData";
import { buildSlots, cycleWindow, msUntilReset, formatPicoseconds, SLOT_FANOUT, SLOT_LEVELS } from "../lib/speedGenealogy";
import { formatTime } from "../lib/helpers";
import { Button, Badge } from "./ui";

// Slot 1, its 8 downlines and their 64 downlines are rendered in full so each
// upline visibly holds its 8 downlines, like the member genealogy.
const VISIBLE_SLOTS = 1 + SLOT_FANOUT + SLOT_FANOUT ** 2;
const SLOT_PAGE_SIZE = 1000; // the API's per-request row cap
const SLOT_QUERY_LIMIT = 10000; // redemptions of the hour to read, oldest first

const LEVEL_LABELS = ["Top upline", "1st level downlines", "2nd level downlines", "3rd level downlines", "4th level downlines", "5th level downlines"];

export default function SpeedGenealogy() {
  const [now, setNow] = useState(Date.now());
  const cycle = cycleWindow(now);
  const { data: members = [] } = useTable("members");
  // Only this hour's redemptions are fetched, oldest first, page by page. The
  // history table grows forever and one capped response silently drops the
  // newest rows, which left fresh redemptions off a busy hour's board.
  const { data: history = [], refetch, error: historyError } = useTable("code_redemption_history", {
    filter: {
      $gte: { redeemed_at: new Date(cycle.start).toISOString() },
      $lt: { redeemed_at: new Date(cycle.end).toISOString() },
    },
    order: "redeemed_at",
    pageSize: SLOT_PAGE_SIZE,
    limit: SLOT_QUERY_LIMIT,
  });
  // An empty hour must say whether redemptions are being recorded at all, so a
  // quiet hour is never mistaken for a broken board.
  const { data: recent = [], refetch: refetchRecent } = useTable("code_redemption_history", {
    order: "-redeemed_at",
    limit: 1,
  });
  const { currentMember } = useCurrentMember(members);

  useEffect(() => {
    const tick = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(tick);
  }, []);

  // Other members can claim a slot at any moment, so refresh while the page is open.
  useEffect(() => {
    const refresh = setInterval(() => { refetch(); refetchRecent(); }, 5000);
    return () => clearInterval(refresh);
  }, [refetch, refetchRecent]);

  const slots = useMemo(() => buildSlots(history, cycle.start), [history, cycle.start]);
  const mySlot = currentMember ? slots.find(slot => slot.memberId === currentMember.id) : null;
  const myUpline = mySlot?.parentRank ? slots.find(slot => slot.rank === mySlot.parentRank) : null;
  const myDownlines = mySlot ? slots.filter(slot => slot.parentRank === mySlot.rank) : [];
  const placedSlots = slots.filter(slot => slot.placed);
  const visibleSlots = placedSlots.slice(0, VISIBLE_SLOTS);

  const levels = useMemo(() => {
    const grouped = [];
    for (const slot of visibleSlots) {
      if (!grouped[slot.level]) grouped[slot.level] = [];
      grouped[slot.level].push(slot);
    }
    return grouped;
  }, [visibleSlots]);

  if (!currentMember) {
    return (
      <div className="min-h-screen flex items-center justify-center p-6">
        <motion.div initial={{ opacity: 0, y: 20 }} animate={{ opacity: 1, y: 0 }} className="text-center max-w-md">
          <div className="w-20 h-20 bg-gradient-to-br from-amber-500 to-orange-600 rounded-3xl mx-auto mb-6 flex items-center justify-center">
            <Zap className="w-10 h-10 text-white" />
          </div>
          <h1 className="text-3xl font-bold text-gray-900 mb-3">Speed Genealogy</h1>
          <p className="text-gray-600 mb-6">Please login to see this hour's slot board.</p>
          <Link to="/MemberLogin">
            <Button className="bg-orange-500 hover:bg-orange-600 text-white text-lg px-8 py-6">Login <ArrowRight className="ml-2 w-5 h-5" /></Button>
          </Link>
        </motion.div>
      </div>
    );
  }

  const lastRedemptionAt = recent[0]?.redeemed_at ? new Date(recent[0].redeemed_at) : null;
  const lastMinutesAgo = lastRedemptionAt ? Math.max(0, Math.round((now - lastRedemptionAt.getTime()) / 60000)) : null;
  const lastRedemptionLabel = lastRedemptionAt
    ? `${lastRedemptionAt.toLocaleString("en-US", { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" })} ${
        lastMinutesAgo < 1 ? "(just now)" : lastMinutesAgo < 60 ? `(${lastMinutesAgo}m ago)` : `(${Math.floor(lastMinutesAgo / 60)}h ${lastMinutesAgo % 60}m ago)`
      }`
    : null;

  const resetSeconds = Math.ceil(msUntilReset(now) / 1000);
  const elapsed = Math.min(1, (now - cycle.start) / (cycle.end - cycle.start));

  return (
    <div className="max-w-6xl mx-auto px-4 sm:px-6 py-8">
      <motion.div initial={{ opacity: 0, y: -20 }} animate={{ opacity: 1, y: 0 }} className="mb-6 flex flex-col lg:flex-row lg:items-center lg:justify-between gap-4">
        <div className="flex items-center gap-3">
          <div className="p-3 bg-gradient-to-br from-amber-500 to-orange-600 rounded-2xl">
            <Zap className="w-6 h-6 text-white" />
          </div>
          <div>
            <h1 className="text-3xl font-bold text-gray-900">Speed Genealogy</h1>
            <p className="text-gray-500">First click, first slot — the board resets every hour.</p>
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Link to="/CodeCabinet"><Button variant="outline"><Archive className="w-4 h-4" /> Code Cabinet</Button></Link>
          <Link to="/History"><Button variant="outline"><Trophy className="w-4 h-4" /> My History</Button></Link>
        </div>
      </motion.div>

      {/* Hourly reset countdown */}
      <div className="bg-gradient-to-r from-slate-900 via-slate-800 to-slate-900 rounded-3xl p-6 text-white shadow-xl mb-6">
        <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
          <div>
            <p className="text-slate-300 text-sm flex items-center gap-2"><Timer className="w-4 h-4 text-amber-400" /> Slots reset in</p>
            <p className="text-4xl font-extrabold tracking-tight mt-1 tabular-nums">{formatTime(resetSeconds)}</p>
            <p className="text-xs text-slate-400 mt-1">At reset, every slot opens again and the next fastest redemption becomes the new top upline.</p>
          </div>
          <div className="text-left sm:text-right">
            <p className="text-slate-300 text-sm">Slots claimed this hour</p>
            <p className="text-4xl font-extrabold mt-1">{slots.length}</p>
            <span className="inline-flex items-center gap-1 text-xs text-emerald-300 mt-1"><RefreshCw className="w-3 h-3 animate-spin" style={{ animationDuration: "3s" }} /> Live board</span>
          </div>
        </div>
        <div className="mt-4 h-2 rounded-full bg-white/10 overflow-hidden">
          <div className="h-full bg-gradient-to-r from-amber-400 to-orange-500 transition-all duration-1000" style={{ width: `${Math.round(elapsed * 100)}%` }} />
        </div>
      </div>

      {/* Your slot */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-4 mb-6">
        <div className={`lg:col-span-2 rounded-3xl border p-6 shadow-sm ${mySlot ? "bg-gradient-to-br from-amber-50 to-orange-50 border-amber-200" : "bg-white border-gray-100"}`}>
          {mySlot ? (
            <>
              <div className="flex items-center gap-3 mb-2">
                <span className={`w-12 h-12 rounded-2xl flex items-center justify-center font-extrabold text-lg ${mySlot.rank === 1 ? "bg-gradient-to-br from-amber-400 to-orange-500 text-white" : "bg-blue-100 text-blue-700"}`}>
                  #{mySlot.rank}
                </span>
                <div>
                  <p className="text-sm text-gray-500">Your slot this hour</p>
                  <p className="text-xl font-bold text-gray-900">
                    {mySlot.rank === 1 ? "Top upline" : `Level ${mySlot.level} downline of #${mySlot.parentRank}${myUpline ? ` @${myUpline.username}` : ""}`}
                  </p>
                </div>
              </div>
              <p className="text-sm text-gray-600">
                Claimed at <span className="font-mono font-semibold">{formatPicoseconds(mySlot.racePicoseconds)}</span> with code <span className="font-mono font-semibold">{mySlot.code}</span>. It expires when the board resets in {formatTime(resetSeconds)}.
              </p>
              {myDownlines.length > 0 && (
                <p className="text-sm text-gray-600 mt-2">
                  Your downlines this hour: {myDownlines.map(slot => `@${slot.username}`).join(", ")}
                </p>
              )}
            </>
          ) : (
            <>
              <div className="flex items-center gap-3 mb-2">
                <span className="w-12 h-12 rounded-2xl bg-gray-100 text-gray-400 flex items-center justify-center"><Zap className="w-6 h-6" /></span>
                <div>
                  <p className="text-sm text-gray-500">Your slot this hour</p>
                  <p className="text-xl font-bold text-gray-900">No slot yet</p>
                </div>
              </div>
              <p className="text-sm text-gray-600">Redeem a code now to claim the next open slot. The earlier your redemption reaches the server, the higher your slot.</p>
              <Link to="/CodeCabinet" className="inline-flex mt-3"><Button className="bg-amber-500 hover:bg-amber-600 text-white"><Archive className="w-4 h-4" /> Redeem a code</Button></Link>
            </>
          )}
        </div>
        <div className="bg-white rounded-3xl border border-gray-100 p-6 shadow-sm">
          <p className="text-sm text-gray-500 flex items-center gap-1"><Trophy className="w-4 h-4 text-amber-500" /> This hour's podium</p>
          <div className="mt-3 space-y-2">
            {slots.slice(0, 3).map(slot => (
              <div key={slot.rank} className={`flex items-center gap-2 text-sm ${slot.memberId === currentMember.id ? "font-bold text-amber-700" : "text-gray-700"}`}>
                <span className={`w-6 h-6 rounded-full flex items-center justify-center text-xs font-bold ${slot.rank === 1 ? "bg-amber-100 text-amber-700" : "bg-gray-100 text-gray-600"}`}>{slot.rank}</span>
                <span className="truncate">@{slot.username}</span>
                {slot.rank === 1 && <Crown className="w-3.5 h-3.5 text-amber-500 ml-auto" />}
              </div>
            ))}
            {slots.length === 0 && <p className="text-sm text-gray-400">The top slot is still open.</p>}
          </div>
        </div>
      </div>

      {/* Hourly board */}
      <div className="bg-white rounded-3xl shadow-lg border border-gray-100 overflow-hidden">
        <div className="px-6 py-4 border-b border-gray-100 flex items-center justify-between gap-3 flex-wrap">
          <div>
            <h2 className="text-lg font-bold text-gray-900">This Hour's Genealogy</h2>
            <p className="text-sm text-gray-500">
              Slot 1 is the upline, the next 8 redemptions sit directly under it, and every upline holds up to {SLOT_FANOUT} downlines down to the {SLOT_LEVELS}th level — the same arrangement as the member genealogy.
            </p>
          </div>
          <Badge className="bg-slate-100 text-slate-600">Picosecond race clock</Badge>
        </div>

        {slots.length === 0 ? (
          <div className="p-12 text-center">
            <Users className="w-12 h-12 text-gray-300 mx-auto mb-3" />
            {historyError ? (
              <>
                <p className="text-red-600 font-medium">The board could not be loaded.</p>
                <p className="text-sm text-gray-500 mt-1">{historyError}</p>
              </>
            ) : (
              <>
                <p className="text-gray-500">No one has redeemed a code this hour. The top slot is available.</p>
                <p className="text-sm text-gray-400 mt-2">
                  {lastRedemptionLabel
                    ? `Last redemption recorded: ${lastRedemptionLabel}.`
                    : "No redemptions have been recorded yet."}
                </p>
              </>
            )}
          </div>
        ) : (
          <div className="p-4 sm:p-6 space-y-6">
            {levels.map((levelSlots, level) => (
              <div key={level}>
                <p className="text-xs font-bold uppercase tracking-wider text-gray-400 mb-2">
                  {LEVEL_LABELS[level] || `Level ${level} downlines`}
                </p>
                <div className={`grid gap-2 ${level === 0 ? "grid-cols-1 sm:max-w-xs" : "grid-cols-2 sm:grid-cols-3 lg:grid-cols-4"}`}>
                  {levelSlots.map(slot => {
                    const isMe = slot.memberId === currentMember.id;
                    const isTop = slot.rank === 1;
                    return (
                      <div
                        key={slot.rank}
                        className={`rounded-2xl border p-3 ${isMe ? "border-amber-400 ring-2 ring-amber-200 bg-amber-50" : isTop ? "border-amber-200 bg-gradient-to-br from-amber-50 to-orange-50" : "border-gray-100 bg-gray-50"}`}
                      >
                        <div className="flex items-center justify-between gap-2">
                          <span className={`w-7 h-7 rounded-lg flex items-center justify-center text-xs font-extrabold ${isTop ? "bg-gradient-to-br from-amber-400 to-orange-500 text-white" : "bg-white text-gray-600 border border-gray-200"}`}>
                            {slot.rank}
                          </span>
                          {isMe && <Badge className="bg-amber-500 text-white">You</Badge>}
                          {!isMe && isTop && <Crown className="w-4 h-4 text-amber-500" />}
                        </div>
                        <p className="font-semibold text-gray-900 truncate mt-2">@{slot.username}</p>
                        <p className="text-[10px] font-mono tabular-nums text-gray-500 mt-0.5 truncate">{formatPicoseconds(slot.racePicoseconds)}</p>
                        <p className="text-[11px] text-gray-400 truncate">
                          {slot.parentRank ? `under #${slot.parentRank}` : "top upline"}
                        </p>
                      </div>
                    );
                  })}
                </div>
              </div>
            ))}
            {placedSlots.length > visibleSlots.length && (
              <p className="text-sm text-gray-500 text-center">
                +{placedSlots.length - visibleSlots.length} more members claimed slots this hour, down to the {SLOT_LEVELS}th level.
              </p>
            )}
            {slots.length > placedSlots.length && (
              <p className="text-sm text-amber-700 text-center">
                {slots.length - placedSlots.length} redemptions are waiting: the {SLOT_LEVELS}-level genealogy is full this hour.
              </p>
            )}
          </div>
        )}
      </div>

      <div className="mt-6 bg-white rounded-3xl border border-gray-100 p-6 shadow-sm">
        <h3 className="font-bold text-gray-900 mb-2">How the hourly race works</h3>
        <ul className="text-sm text-gray-600 space-y-1.5 list-disc pl-5">
          <li>The first code redeemed in the hour takes slot 1 — the top upline.</li>
          <li>Each later redemption fills the next slot: every upline takes up to {SLOT_FANOUT} direct downlines, down to the {SLOT_LEVELS}th level, exactly like the member genealogy.</li>
          <li>Slots last until the board resets at the top of the hour, then every slot opens again.</li>
          <li>Order is decided by the server's first-click sequence at picosecond resolution, so device clocks cannot change your position.</li>
          <li>Each slot shows a 12-digit picosecond clock: the server time down to microseconds, then the redemption's insert position inside that microsecond.</li>
          <li>Only your first redemption in an hour counts, so redeeming again does not move you up.</li>
          <li>Every member has room for {SLOT_FANOUT} direct downlines per level.</li>
        </ul>
      </div>
    </div>
  );
}
