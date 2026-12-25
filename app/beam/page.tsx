"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import ThemeToggle from "@/components/ThemeToggle";
import { Radio, ArrowRight, ChevronLeft, ShieldCheck, Clipboard, Zap } from "lucide-react";

export default function BeamCodeEntryPage() {
  const router = useRouter();
  const [code, setCode] = useState("");

  const handleJoin = (e: React.FormEvent) => {
    e.preventDefault();
    const cleaned = code.trim().toUpperCase();
    if (!cleaned) return;
    router.push(`/beam/${cleaned}`);
  };

  const handlePasteCode = async () => {
    try {
      const text = await navigator.clipboard.readText();
      const cleaned = text.trim().toUpperCase().replace(/[^A-Z0-9]/g, "").slice(0, 12);
      if (cleaned) setCode(cleaned);
    } catch {
      // Clipboard read denied or unavailable
    }
  };

  return (
    <div className="min-h-screen bg-background text-foreground flex flex-col items-center justify-center p-4 sm:p-6 font-sans relative overflow-hidden">
      {/* Subtle Ambient Glow */}
      <div className="absolute -top-24 -left-24 w-72 h-72 rounded-full bg-emerald-500/10 blur-[100px] pointer-events-none" />
      <div className="absolute -bottom-24 -right-24 w-72 h-72 rounded-full bg-sky-500/10 blur-[100px] pointer-events-none" />

      <div className="absolute top-4 left-4 z-10">
        <button
          onClick={() => (window.history.length > 1 ? router.back() : router.push("/"))}
          className="flex items-center gap-1.5 px-3.5 py-2 rounded-full glass-clear hover:glass-frosted border border-slate-300 dark:border-white/15 text-xs font-semibold transition-all"
          title="Return"
        >
          <ChevronLeft size={16} />
          <span>Return</span>
        </button>
      </div>
      <div className="absolute top-4 right-4 z-10">
        <ThemeToggle />
      </div>

      <div className="w-full max-w-md flex flex-col items-center gap-4 relative z-10">
        <form
          onSubmit={handleJoin}
          className="w-full glass-frosted border border-slate-300/80 dark:border-white/20 rounded-3xl p-6 sm:p-8 shadow-2xl flex flex-col items-center text-center gap-5"
        >
          <div className="relative">
            <div className="w-16 h-16 rounded-2xl glass-clear border border-slate-300 dark:border-white/20 flex items-center justify-center shadow-inner">
              <Radio size={30} className="text-slate-900 dark:text-white" />
            </div>
            <span className="absolute -bottom-1 -right-1 w-6 h-6 rounded-full bg-emerald-500 text-white flex items-center justify-center shadow-md">
              <Zap size={12} />
            </span>
          </div>

          <div className="space-y-1.5">
            <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full glass-clear border border-slate-300 dark:border-white/15 text-[10px] font-bold uppercase tracking-wider">
              <ShieldCheck size={11} className="text-emerald-500" /> PadX AirDrop • WebRTC P2P
            </span>
            <h1 className="text-2xl font-extrabold tracking-tight">Receive P2P Beam</h1>
            <p className="text-xs text-slate-600 dark:text-gray-400 max-w-xs mx-auto">
              Enter the 6-character Beam code from any device to stream unlimited files directly with zero cloud storage.
            </p>
          </div>

          <div className="w-full relative">
            <input
              type="text"
              value={code}
              onChange={(e) => setCode(e.target.value.toUpperCase())}
              placeholder="K9M2X4"
              maxLength={12}
              autoFocus
              className="w-full px-4 py-3.5 pr-12 rounded-2xl glass-clear border border-slate-300 dark:border-white/20 focus:border-slate-500 dark:focus:border-white/50 outline-none text-center font-mono text-2xl font-black tracking-[0.28em] uppercase"
            />
            <button
              type="button"
              onClick={handlePasteCode}
              className="absolute right-2.5 top-1/2 -translate-y-1/2 p-2 rounded-xl glass-clear hover:glass-frosted border border-slate-300/70 dark:border-white/15 text-slate-600 dark:text-gray-300"
              title="Paste Code"
            >
              <Clipboard size={15} />
            </button>
          </div>

          <button
            type="submit"
            disabled={!code.trim()}
            className="w-full py-3.5 rounded-2xl bg-slate-900 text-white dark:bg-white dark:text-black font-bold text-xs flex items-center justify-center gap-2 hover:opacity-90 disabled:opacity-40 transition-all shadow-lg"
          >
            <span>Connect &amp; Stream File</span>
            <ArrowRight size={14} />
          </button>

          <div className="w-full pt-2 border-t border-slate-200/70 dark:border-white/10 flex items-center justify-between text-[11px] font-mono text-slate-500 dark:text-gray-400">
            <span>E2E Encrypted</span>
            <span>•</span>
            <span>No Size Limit</span>
            <span>•</span>
            <span>Direct Transfer</span>
          </div>
        </form>
      </div>
    </div>
  );
}
