import React from "react";
import { Link } from "react-router-dom";
import { motion } from "framer-motion";
import { Wallet as WalletIcon, ArrowRight, TrendingUp, TrendingDown, ShoppingBag, History as HistoryIcon, Banknote } from "lucide-react";
import { useTable, useCurrentMember } from "../lib/useData";
import { money, formatDate, TRANSACTION_TYPES } from "../lib/helpers";
import { Button, Badge } from "./ui";

export default function Wallet() {
  const { data: members = [] } = useTable("members");
  const { data: transactions = [] } = useTable("transactions");
  const { data: settings = [] } = useTable("system_settings");
  const { currentMember } = useCurrentMember(members);

  const productConversionVisible = settings.find(s => s.setting_key === "tab_product_conversion_visible")?.setting_value !== "false";

  if (!currentMember) {
    return (
      <div className="min-h-screen flex items-center justify-center p-6">
        <motion.div initial={{ opacity: 0, y: 20 }} animate={{ opacity: 1, y: 0 }} className="text-center max-w-md">
          <div className="w-20 h-20 bg-gradient-to-br from-blue-500 to-indigo-600 rounded-3xl mx-auto mb-6 flex items-center justify-center">
            <WalletIcon className="w-10 h-10 text-white" />
          </div>
          <h1 className="text-3xl font-bold text-gray-900 mb-3">Wallet</h1>
          <p className="text-gray-600 mb-6">Please login to view your wallet.</p>
          <Link to="/MemberLogin">
            <Button className="bg-orange-500 hover:bg-orange-600 text-white text-lg px-8 py-6">Login <ArrowRight className="ml-2 w-5 h-5" /></Button>
          </Link>
        </motion.div>
      </div>
    );
  }

  const myTx = transactions.filter(t => t.member_id === currentMember.id);
  const lastWithdrawal = myTx
    .filter(t => (t.type === "withdrawal" || t.type === "product_conversion") && t.status === "completed")
    .sort((a, b) => new Date(b.created_date || b.created_at) - new Date(a.created_date || a.created_at))[0];
  const lastWDate = lastWithdrawal ? new Date(lastWithdrawal.created_date || lastWithdrawal.created_at) : null;

  const availableBalance = myTx
    .filter(t => ["level_bonus", "referral_bonus", "adjustment"].includes(t.type) && (!lastWDate || new Date(t.created_date || t.created_at) > lastWDate))
    .reduce((sum, t) => sum + Number(t.amount || 0), 0);

  const productWalletBalance = myTx
    .filter(t => t.type === "product_conversion" && t.status === "completed")
    .reduce((sum, t) => sum + Math.abs(Number(t.amount || 0)), 0);

  const totalWithdrawn = myTx
    .filter(t => t.type === "withdrawal" && t.status === "completed")
    .reduce((sum, t) => sum + Math.abs(Number(t.amount || 0)), 0);

  const lifetimeEarned = myTx
    .filter(t => ["level_bonus", "referral_bonus", "adjustment"].includes(t.type))
    .reduce((sum, t) => sum + Number(t.amount || 0), 0);

  const recentTx = [...myTx]
    .sort((a, b) => new Date(b.created_date || b.created_at) - new Date(a.created_date || a.created_at))
    .slice(0, 8);

  return (
    <div className="max-w-7xl mx-auto px-4 sm:px-6 py-8">
      <motion.div initial={{ opacity: 0, y: -20 }} animate={{ opacity: 1, y: 0 }} className="mb-8 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
        <div className="flex items-center gap-3">
          <div className="p-3 bg-gradient-to-br from-blue-500 to-indigo-600 rounded-2xl">
            <WalletIcon className="w-6 h-6 text-white" />
          </div>
          <div>
            <h1 className="text-3xl font-bold text-gray-900">Wallet</h1>
            <p className="text-gray-500">Your balance, product wallet and recent movements</p>
          </div>
        </div>
        <div className="flex flex-wrap gap-2">
          <Link to="/Dashboard"><Button className="bg-emerald-600 hover:bg-emerald-700 text-white"><Banknote className="w-4 h-4" /> Withdraw / Convert</Button></Link>
          <Link to="/Earnings"><Button variant="outline"><HistoryIcon className="w-4 h-4" /> All Transactions</Button></Link>
        </div>
      </motion.div>

      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-6 mb-8">
        <motion.div initial={{ opacity: 0, y: 20 }} animate={{ opacity: 1, y: 0 }} className="bg-gradient-to-br from-emerald-500 to-teal-600 rounded-3xl p-6 text-white shadow-xl">
          <TrendingUp className="w-8 h-8 mb-3" />
          <p className="text-emerald-100 text-sm">Available Balance</p>
          <p className="text-4xl font-extrabold mt-1">{money(availableBalance)}</p>
        </motion.div>
        {productConversionVisible && (
          <motion.div initial={{ opacity: 0, y: 20 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: 0.1 }} className="bg-gradient-to-br from-purple-500 to-pink-600 rounded-3xl p-6 text-white shadow-xl">
            <ShoppingBag className="w-8 h-8 mb-3" />
            <p className="text-purple-100 text-sm">Product Wallet</p>
            <p className="text-4xl font-extrabold mt-1">{money(productWalletBalance)}</p>
          </motion.div>
        )}
        <motion.div initial={{ opacity: 0, y: 20 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: 0.2 }} className="bg-gradient-to-br from-blue-500 to-indigo-600 rounded-3xl p-6 text-white shadow-xl">
          <WalletIcon className="w-8 h-8 mb-3" />
          <p className="text-blue-100 text-sm">Total Withdrawn</p>
          <p className="text-4xl font-extrabold mt-1">{money(totalWithdrawn)}</p>
        </motion.div>
        <motion.div initial={{ opacity: 0, y: 20 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: 0.3 }} className="bg-gradient-to-br from-amber-500 to-orange-600 rounded-3xl p-6 text-white shadow-xl">
          <TrendingDown className="w-8 h-8 mb-3" />
          <p className="text-amber-100 text-sm">Lifetime Earnings</p>
          <p className="text-4xl font-extrabold mt-1">{money(lifetimeEarned)}</p>
        </motion.div>
      </div>

      <motion.div initial={{ opacity: 0, y: 10 }} animate={{ opacity: 1, y: 0 }} className="bg-white rounded-3xl shadow-lg border border-gray-100 overflow-hidden">
        <div className="p-6 border-b border-gray-100 flex items-center justify-between gap-4 flex-wrap">
          <h2 className="text-lg font-bold text-gray-900">Recent Wallet Activity</h2>
          <Link to="/Earnings" className="text-sm font-medium text-amber-600 hover:text-amber-700 flex items-center gap-1">Full history <ArrowRight className="w-4 h-4" /></Link>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full">
            <thead>
              <tr className="border-b border-gray-100">
                <th className="text-left px-6 py-3 text-xs font-semibold text-gray-500 uppercase tracking-wider">Date</th>
                <th className="text-left px-6 py-3 text-xs font-semibold text-gray-500 uppercase tracking-wider">Type</th>
                <th className="text-left px-6 py-3 text-xs font-semibold text-gray-500 uppercase tracking-wider">Description</th>
                <th className="text-right px-6 py-3 text-xs font-semibold text-gray-500 uppercase tracking-wider">Amount</th>
              </tr>
            </thead>
            <tbody>
              {recentTx.length === 0 ? (
                <tr><td colSpan="4" className="text-center py-12 text-gray-400">No wallet activity yet</td></tr>
              ) : recentTx.map(tx => {
                const typeInfo = TRANSACTION_TYPES[tx.type] || { label: tx.type, color: "bg-gray-100 text-gray-700" };
                const isOut = tx.type === "withdrawal" || tx.type === "product_conversion";
                return (
                  <tr key={tx.id} className="border-b border-gray-50 hover:bg-gray-50">
                    <td className="px-6 py-4 text-sm text-gray-600">{formatDate(tx.created_date || tx.created_at)}</td>
                    <td className="px-6 py-4"><Badge className={typeInfo.color}>{typeInfo.label}</Badge></td>
                    <td className="px-6 py-4 text-sm text-gray-600">{tx.description || "—"}</td>
                    <td className={`px-6 py-4 text-right font-bold ${isOut ? "text-red-600" : "text-emerald-600"}`}>
                      {isOut ? "-" : "+"}{money(tx.amount)}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </motion.div>
    </div>
  );
}
