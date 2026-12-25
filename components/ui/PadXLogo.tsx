"use client";

import React from "react";

interface PadXLogoProps {
  size?: "sm" | "md" | "lg";
  className?: string;
}

/** Crisp theme-adaptive PadX wordmark matching the home screen gradient style with zero box background. */
export default function PadXLogo({ size = "md", className = "" }: PadXLogoProps) {
  const textSize =
    size === "sm"
      ? "text-2xl"
      : size === "lg"
        ? "text-4xl sm:text-5xl"
        : "text-3xl";

  return (
    <span
      className={`inline-flex items-baseline font-black tracking-tight select-none leading-none ${textSize} ${className}`}
    >
      <span className="text-slate-900 dark:text-white">Pad</span>
      <span className="bg-gradient-to-br from-slate-700 via-slate-500 to-slate-800 dark:from-white dark:via-slate-300 dark:to-slate-500 bg-clip-text text-transparent">
        X
      </span>
    </span>
  );
}
