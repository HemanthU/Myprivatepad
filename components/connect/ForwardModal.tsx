"use client";

import React from "react";
import { PairedDevice } from "@/lib/dropDevices";
import { Forward, Laptop, Users, X } from "lucide-react";

interface ForwardModalProps {
  open: boolean;
  devices: PairedDevice[];
  rooms: string[];
  onClose: () => void;
  onSelectTarget: (target: { kind: "device" | "room"; id: string; name: string }) => void;
}

export default function ForwardModal({
  open,
  devices,
  rooms,
  onClose,
  onSelectTarget,
}: ForwardModalProps) {
  if (!open) return null;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/60 backdrop-blur-sm"
      onClick={onClose}
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="w-full max-w-sm rounded-3xl bg-white/92 dark:bg-zinc-900/92 backdrop-blur-2xl border border-slate-900/12 dark:border-white/15 shadow-2xl p-5 space-y-4"
      >
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2">
            <Forward size={16} className="text-emerald-500" />
            <h3 className="text-sm font-extrabold">Forward To...</h3>
          </div>
          <button
            onClick={onClose}
            className="p-1.5 rounded-full glass-clear border border-white/15"
          >
            <X size={14} />
          </button>
        </div>

        <div className="max-h-72 overflow-y-auto space-y-1.5">
          {devices.map((d) => (
            <button
              key={d.deviceId}
              onClick={() => onSelectTarget({ kind: "device", id: d.deviceId, name: d.deviceName })}
              className="w-full px-3 py-2.5 rounded-2xl glass-clear hover:glass-frosted border border-white/10 flex items-center gap-2.5 text-left"
            >
              <Laptop size={15} />
              <span className="text-xs font-bold truncate">{d.deviceName}</span>
            </button>
          ))}
          {rooms.map((r) => (
            <button
              key={r}
              onClick={() => onSelectTarget({ kind: "room", id: r, name: `Room ${r}` })}
              className="w-full px-3 py-2.5 rounded-2xl glass-clear hover:glass-frosted border border-white/10 flex items-center gap-2.5 text-left"
            >
              <Users size={15} />
              <span className="text-xs font-mono font-bold truncate">#{r}</span>
            </button>
          ))}
          {devices.length === 0 && rooms.length === 0 && (
            <p className="text-xs text-center py-4 text-slate-400">No paired devices or rooms yet.</p>
          )}
        </div>
      </div>
    </div>
  );
}
