"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import ThemeToggle from "@/components/ThemeToggle";
import PadXLogo from "@/components/ui/PadXLogo";
import { Radio, FileText, ArrowRight } from "lucide-react";

export default function ShareTargetPage() {
  const router = useRouter();
  const [sharedText, setSharedText] = useState("");
  const [padSlug, setPadSlug] = useState("");

  useEffect(() => {
    if (typeof window === "undefined") return;
    const params = new URLSearchParams(window.location.search);
    const parts = [params.get("title"), params.get("text"), params.get("url")]
      .filter(Boolean)
      .map((s) => s!.trim());
    setSharedText(Array.from(new Set(parts)).join("\n"));
  }, []);

  const handleOpenDrop = () => {
    const q = sharedText ? `?shareText=${encodeURIComponent(sharedText)}` : "";
    router.push(`/drop${q}`);
  };

  const handleOpenPad = (e: React.FormEvent) => {
    e.preventDefault();
    const cleaned = padSlug.trim().toLowerCase().replace(/[^a-z0-9-_]/g, "");
    if (!cleaned) return;
    if (sharedText) {
      try {
        localStorage.setItem(`padx_backup_${cleaned}`, sharedText);
      } catch {}
    }
    router.push(`/${cleaned}`);
  };

  return (
    <div className="min-h-screen bg-background text-foreground flex flex-col items-center justify-center p-4 sm:p-6 font-sans relative">
      <div className="absolute top-4 right-4">
        <ThemeToggle />
      </div>

      <div className="w-full max-w-md glass-frosted border border-slate-300/80 dark:border-white/20 rounded-3xl p-6 sm:p-8 shadow-2xl flex flex-col items-center gap-5 text-center">
        <PadXLogo size="md" />
        <p className="text-xs font-mono uppercase tracking-widest text-slate-500 dark:text-gray-400">
          Share to PadX
        </p>

        {sharedText && (
          <pre className="w-full max-h-32 overflow-auto p-3 rounded-2xl glass-clear border border-slate-300/60 dark:border-white/15 text-xs font-mono text-left whitespace-pre-wrap break-words">
            {sharedText}
          </pre>
        )}

        <button
          type="button"
          onClick={handleOpenDrop}
          className="w-full py-3.5 px-4 rounded-2xl bg-slate-900 text-white dark:bg-white dark:text-black font-bold text-xs uppercase tracking-wider flex items-center justify-center gap-2 shadow-lg hover:opacity-90"
        >
          <Radio size={15} />
          <span>Send via PadX Drop</span>
        </button>

        <form onSubmit={handleOpenPad} className="w-full flex items-center gap-2">
          <div className="relative flex-1">
            <FileText size={14} className="absolute left-3.5 top-1/2 -translate-y-1/2 text-slate-400" />
            <input
              value={padSlug}
              onChange={(e) => setPadSlug(e.target.value)}
              placeholder="Save to #pad slug..."
              className="w-full pl-9 pr-3 py-3 rounded-2xl glass-clear border border-slate-300 dark:border-white/20 text-xs outline-none"
            />
          </div>
          <button
            type="submit"
            disabled={!padSlug.trim()}
            className="p-3 rounded-2xl glass-clear hover:glass-frosted border border-slate-300 dark:border-white/20 disabled:opacity-40"
            title="Open Pad"
          >
            <ArrowRight size={16} />
          </button>
        </form>
      </div>
    </div>
  );
}
