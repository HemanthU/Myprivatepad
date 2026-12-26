"use client";

import React, { useEffect, useState } from "react";
import { DropHistoryItem, getDropHistory, clearDropHistory } from "@/lib/dropHistory";
import { formatSize, getFileCategory } from "@/lib/fileUtils";
import { formatDistanceToNow } from "date-fns";
import { Search, Trash, ArrowUpRight, ArrowDownLeft, ShieldCheck } from "lucide-react";

export default function DropHistoryPanel() {
  const [items, setItems] = useState<DropHistoryItem[]>([]);
  const [search, setSearch] = useState("");
  const [filter, setFilter] = useState<"all" | "sent" | "received" | "text">("all");

  useEffect(() => {
    setItems(getDropHistory());
  }, []);

  const totalSentBytes = items
    .filter((i) => i.direction === "sent")
    .reduce((acc, i) => acc + (i.fileSize || 0), 0);
  const totalReceivedBytes = items
    .filter((i) => i.direction === "received")
    .reduce((acc, i) => acc + (i.fileSize || 0), 0);

  const filtered = items.filter((item) => {
    if (filter === "sent" && item.direction !== "sent") return false;
    if (filter === "received" && item.direction !== "received") return false;
    if (
      filter === "text" &&
      item.fileType !== "text/padx-drop" &&
      getFileCategory(item.fileType, item.fileName) !== "text"
    ) {
      return false;
    }
    if (
      search.trim() &&
      !item.fileName.toLowerCase().includes(search.toLowerCase()) &&
      !item.code.toLowerCase().includes(search.toLowerCase())
    ) {
      return false;
    }
    return true;
  });

  return (
    <div className="w-full flex flex-col gap-3 text-left">
      {/* Storage & Transfer Stats */}
      <div className="grid grid-cols-3 gap-2 text-center">
        <div className="p-2.5 rounded-2xl glass-clear border border-slate-300/70 dark:border-white/15">
          <p className="text-[10px] font-mono text-slate-500 dark:text-gray-400">TRANSFERS</p>
          <p className="text-sm font-black">{items.length}</p>
        </div>
        <div className="p-2.5 rounded-2xl glass-clear border border-slate-300/70 dark:border-white/15">
          <p className="text-[10px] font-mono text-slate-500 dark:text-gray-400">SENT</p>
          <p className="text-sm font-black">{formatSize(totalSentBytes)}</p>
        </div>
        <div className="p-2.5 rounded-2xl glass-clear border border-slate-300/70 dark:border-white/15">
          <p className="text-[10px] font-mono text-slate-500 dark:text-gray-400">RECEIVED</p>
          <p className="text-sm font-black">{formatSize(totalReceivedBytes)}</p>
        </div>
      </div>

      {/* Search + Clear */}
      <div className="flex items-center gap-2">
        <div className="relative flex-1">
          <Search size={13} className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" />
          <input
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search filename or code..."
            className="w-full pl-8 pr-3 py-2 rounded-xl glass-clear border border-slate-300 dark:border-white/20 text-xs outline-none"
          />
        </div>
        {items.length > 0 && (
          <button
            type="button"
            onClick={() => {
              clearDropHistory();
              setItems([]);
            }}
            className="p-2 rounded-xl bg-red-500/10 text-red-500 border border-red-500/20 hover:bg-red-500/20"
            title="Clear History"
          >
            <Trash size={14} />
          </button>
        )}
      </div>

      {/* Filter Pills */}
      <div className="flex items-center gap-1.5">
        {(["all", "sent", "received", "text"] as const).map((f) => (
          <button
            key={f}
            type="button"
            onClick={() => setFilter(f)}
            className={`px-2.5 py-1 rounded-xl text-[11px] font-bold capitalize transition-all ${
              filter === f
                ? "bg-slate-900 text-white dark:bg-white dark:text-black"
                : "glass-clear text-slate-500 dark:text-gray-400 border border-slate-300/60 dark:border-white/10"
            }`}
          >
            {f}
          </button>
        ))}
      </div>

      {/* History List */}
      <div className="space-y-2 max-h-56 overflow-y-auto">
        {filtered.length === 0 ? (
          <p className="text-xs text-center text-slate-500 dark:text-gray-400 py-6 font-mono">
            No transfers recorded yet
          </p>
        ) : (
          filtered.map((item) => (
            <div
              key={item.id}
              className="flex items-center justify-between gap-2 px-3 py-2.5 rounded-2xl glass-clear border border-slate-300/70 dark:border-white/15"
            >
              <div className="flex items-center gap-2.5 min-w-0">
                <div className="p-1.5 rounded-lg glass-clear border border-white/10 shrink-0">
                  {item.direction === "sent" ? (
                    <ArrowUpRight size={13} className="text-sky-500" />
                  ) : (
                    <ArrowDownLeft size={13} className="text-emerald-500" />
                  )}
                </div>
                <div className="min-w-0">
                  <div className="flex items-center gap-1.5">
                    <p className="text-xs font-bold truncate">{item.fileName}</p>
                    {item.verified && (
                      <ShieldCheck size={11} className="text-emerald-500 shrink-0" />
                    )}
                  </div>
                  <p className="text-[10px] font-mono text-slate-500 dark:text-gray-400">
                    {formatSize(item.fileSize)} • {item.code} •{" "}
                    {formatDistanceToNow(new Date(item.timestamp), { addSuffix: true })}
                  </p>
                </div>
              </div>
            </div>
          ))
        )}
      </div>
    </div>
  );
}
