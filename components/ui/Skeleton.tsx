"use client";

import React from "react";

export function FileListSkeleton({ rows = 4 }: { rows?: number }) {
  return (
    <div className="w-full glass-frosted border border-slate-300/80 dark:border-white/12 rounded-2xl overflow-hidden divide-y divide-slate-200 dark:divide-white/[0.06]">
      {Array.from({ length: rows }).map((_, i) => (
        <div key={i} className="px-5 py-4 flex items-center justify-between gap-4">
          <div className="flex items-center gap-3 flex-1 min-w-0">
            <div className="w-10 h-10 rounded-xl skeleton-shimmer shrink-0" />
            <div className="space-y-2 flex-1 max-w-xs">
              <div className="h-3.5 rounded-md skeleton-shimmer w-3/4" />
              <div className="h-2.5 rounded-md skeleton-shimmer w-1/2" />
            </div>
          </div>
          <div className="hidden sm:block h-5 w-16 rounded-lg skeleton-shimmer" />
          <div className="flex items-center gap-2 shrink-0">
            <div className="h-8 w-20 rounded-xl skeleton-shimmer" />
            <div className="h-8 w-8 rounded-xl skeleton-shimmer" />
          </div>
        </div>
      ))}
    </div>
  );
}

export function FileGridSkeleton({ cards = 6 }: { cards?: number }) {
  return (
    <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
      {Array.from({ length: cards }).map((_, i) => (
        <div
          key={i}
          className="glass-frosted border border-slate-300/80 dark:border-white/12 rounded-2xl p-4 flex flex-col gap-3"
        >
          <div className="flex items-center gap-3">
            <div className="w-11 h-11 rounded-xl skeleton-shimmer shrink-0" />
            <div className="space-y-2 flex-1">
              <div className="h-3.5 rounded-md skeleton-shimmer w-4/5" />
              <div className="h-2.5 rounded-md skeleton-shimmer w-2/5" />
            </div>
          </div>
          <div className="h-24 rounded-xl skeleton-shimmer w-full" />
          <div className="flex items-center justify-between pt-1">
            <div className="h-7 w-20 rounded-xl skeleton-shimmer" />
            <div className="h-7 w-24 rounded-xl skeleton-shimmer" />
          </div>
        </div>
      ))}
    </div>
  );
}

export function EditorSkeleton() {
  const widths = ["w-3/4", "w-full", "w-5/6", "w-2/3", "w-11/12", "w-1/2", "w-4/5", "w-3/5"];
  return (
    <div className="w-full h-full p-5 sm:p-8 flex flex-col gap-3.5 select-none">
      {widths.map((w, i) => (
        <div key={i} className={`h-3.5 rounded-md skeleton-shimmer ${w}`} />
      ))}
    </div>
  );
}

export function PageCardSkeleton({ label = "Loading..." }: { label?: string }) {
  return (
    <div className="min-h-screen bg-background text-foreground flex flex-col items-center justify-center p-6 font-sans">
      <div className="w-full max-w-lg glass-frosted border border-slate-300/70 dark:border-white/12 rounded-3xl p-6 sm:p-8 shadow-2xl space-y-5">
        <div className="flex items-center gap-3">
          <div className="w-11 h-11 rounded-2xl skeleton-shimmer shrink-0" />
          <div className="space-y-2 flex-1">
            <div className="h-4 rounded-md skeleton-shimmer w-2/3" />
            <div className="h-3 rounded-md skeleton-shimmer w-1/3" />
          </div>
        </div>
        <div className="h-44 rounded-2xl skeleton-shimmer w-full" />
        <div className="flex items-center justify-between gap-3">
          <div className="h-9 rounded-xl skeleton-shimmer flex-1" />
          <div className="h-9 rounded-xl skeleton-shimmer w-28" />
        </div>
        <p className="text-[11px] font-mono text-center text-slate-500 dark:text-gray-400">
          {label}
        </p>
      </div>
    </div>
  );
}
