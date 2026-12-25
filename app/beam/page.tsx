"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import ThemeToggle from "@/components/ThemeToggle";
import { Radio, ArrowRight, ChevronLeft, ShieldCheck } from "lucide-react";

export default function BeamCodeEntryPage() {
  const router = useRouter();
  const [code, setCode] = useState("");

  const handleJoin = (e: React.FormEvent) => {
    e.preventDefault();
    const cleaned = code.trim().toUpperCase();
    if (!cleaned) return;
    router.push(`/beam/${cleaned}`);
  };

  return (
    <div className="min-h-screen bg-background text-foreground flex flex-col items-center justify-center p-6 font-sans relative">
      <div className="absolute top-4 left-4">
        <button
          onClick={() => (window.history.length > 1 ? router.back() : router.push("/"))}
          className="flex items-center gap-1.5 px-3 py-2 rounded-full glass-clear hover:glass-frosted border border-slate-300 dark:border-white/15 text-xs font-semibold"
          title="Return"
        >
          <ChevronLeft size={16} />
          <span>Return</span>
        </button>
      </div>
      <div className="absolute top-4 right-4">
        <ThemeToggle />
      </div>

      <form
        onSubmit={handleJoin}
        className="w-full max-w-sm glass-frosted border border-slate-300 dark:border-white/20 rounded-3xl p-8 shadow-2xl flex flex-col items-center text-center gap-5"
      >
        <div className="w-16 h-16 rounded-2xl glass-clear border border-slate-300 dark:border-white/15 flex items-center justify-center">
          <Radio size={30} className="text-slate-900 dark:text-white" />
        </div>
        <div>
          <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full glass-clear border border-slate-300 dark:border-white/15 text-[10px] font-bold uppercase tracking-wider mb-2">
            <ShieldCheck size={11} /> WebRTC P2P Receive
          </span>
          <h1 className="text-xl font-extrabold">Enter P2P Beam Code</h1>
          <p className="text-xs text-slate-600 dark:text-gray-400 mt-1">
            Type the 6-character code from the sender to stream any file directly.
          </p>
        </div>

        <input
          type="text"
          value={code}
          onChange={(e) => setCode(e.target.value.toUpperCase())}
          placeholder="e.g. K9M2X4"
          maxLength={12}
          autoFocus
          className="w-full px-4 py-3 rounded-2xl glass-clear border border-slate-300 dark:border-white/20 focus:border-slate-500 dark:focus:border-white/50 outline-none text-center font-mono text-xl font-extrabold tracking-[0.25em] uppercase"
        />

        <button
          type="submit"
          disabled={!code.trim()}
          className="w-full py-3 rounded-2xl bg-slate-900 text-white dark:bg-white dark:text-black font-bold text-xs flex items-center justify-center gap-2 hover:opacity-90 disabled:opacity-40 transition-all"
        >
          <span>Connect &amp; Download</span>
          <ArrowRight size={14} />
        </button>
      </form>
    </div>
  );
}
