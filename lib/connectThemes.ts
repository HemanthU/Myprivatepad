export type BubbleAccentId =
  | "emerald"
  | "monochrome"
  | "indigo"
  | "rose"
  | "amber"
  | "cyan";

export interface BubbleAccentTheme {
  id: BubbleAccentId;
  name: string;
  swatch: string;
  myBubbleClass: string;
  accentBadgeClass: string;
  accentTextClass: string;
}

export const BUBBLE_ACCENTS: Record<BubbleAccentId, BubbleAccentTheme> = {
  emerald: {
    id: "emerald",
    name: "WhatsApp Emerald",
    swatch: "#10b981",
    myBubbleClass:
      "bg-emerald-600 text-white dark:bg-emerald-600/90 dark:text-white border-emerald-500/30",
    accentBadgeClass: "bg-emerald-500 text-white",
    accentTextClass: "text-emerald-500",
  },
  monochrome: {
    id: "monochrome",
    name: "PadX Obsidian",
    swatch: "#1e293b",
    myBubbleClass:
      "bg-slate-900 text-white dark:bg-white dark:text-slate-950 border-transparent",
    accentBadgeClass: "bg-slate-900 text-white dark:bg-white dark:text-black",
    accentTextClass: "text-slate-900 dark:text-white",
  },
  indigo: {
    id: "indigo",
    name: "Royal Indigo",
    swatch: "#6366f1",
    myBubbleClass:
      "bg-indigo-600 text-white dark:bg-indigo-500/90 dark:text-white border-indigo-400/30",
    accentBadgeClass: "bg-indigo-500 text-white",
    accentTextClass: "text-indigo-500",
  },
  rose: {
    id: "rose",
    name: "Rose Quartz",
    swatch: "#f43f5e",
    myBubbleClass:
      "bg-rose-600 text-white dark:bg-rose-500/90 dark:text-white border-rose-400/30",
    accentBadgeClass: "bg-rose-500 text-white",
    accentTextClass: "text-rose-500",
  },
  amber: {
    id: "amber",
    name: "Sunset Amber",
    swatch: "#f59e0b",
    myBubbleClass:
      "bg-amber-600 text-white dark:bg-amber-500/90 dark:text-slate-950 border-amber-400/30",
    accentBadgeClass: "bg-amber-500 text-slate-950",
    accentTextClass: "text-amber-500",
  },
  cyan: {
    id: "cyan",
    name: "Cyber Cyan",
    swatch: "#06b6d4",
    myBubbleClass:
      "bg-cyan-600 text-white dark:bg-cyan-500/90 dark:text-slate-950 border-cyan-400/30",
    accentBadgeClass: "bg-cyan-500 text-slate-950",
    accentTextClass: "text-cyan-500",
  },
};

export type WallpaperPresetId =
  | "particles"
  | "doodle"
  | "aurora"
  | "midnight"
  | "forest"
  | "sunset"
  | "minimal"
  | "custom";

export interface WallpaperPreset {
  id: WallpaperPresetId;
  name: string;
  previewStyle: string;
  darkStyle: string;
  lightStyle: string;
}

const DOODLE_SVG = encodeURIComponent(
  `<svg xmlns='http://www.w3.org/2000/svg' width='140' height='140' viewBox='0 0 140 140'><g fill='none' stroke='currentColor' stroke-width='1.2' opacity='0.09'><circle cx='24' cy='24' r='10'/><path d='M75 18 l12 12 m0 -12 l-12 12'/><rect x='104' y='16' width='16' height='14' rx='4'/><path d='M20 74 q10 -12 20 0 t20 0'/><polygon points='84,64 96,84 72,84'/><circle cx='116' cy='78' r='7'/><path d='M18 112 h18 v12 h-10 l-5 5 v-5 h-3 z'/><path d='M74 114 c4 -8 14 -8 18 0 c-4 8 -14 8 -18 0 z'/><path d='M110 108 l8 16 l8 -16 z'/></g></svg>`
);

export const WALLPAPER_PRESETS: Record<WallpaperPresetId, WallpaperPreset> = {
  particles: {
    id: "particles",
    name: "Antigravity Spheres",
    previewStyle: "radial-gradient(circle at 30% 30%, #1e293b, #020617)",
    darkStyle: "transparent",
    lightStyle: "transparent",
  },
  doodle: {
    id: "doodle",
    name: "WhatsApp Doodle",
    previewStyle: `linear-gradient(135deg, #0b141a 0%, #111b21 100%)`,
    darkStyle: `url("data:image/svg+xml,${DOODLE_SVG}"), linear-gradient(160deg, #0b141a 0%, #101d24 100%)`,
    lightStyle: `url("data:image/svg+xml,${DOODLE_SVG}"), linear-gradient(160deg, #efeae2 0%, #e5ddd5 100%)`,
  },
  aurora: {
    id: "aurora",
    name: "Aurora Glass",
    previewStyle: "linear-gradient(135deg, #064e3b 0%, #0f172a 50%, #312e81 100%)",
    darkStyle:
      "radial-gradient(circle at 15% 20%, rgba(16,185,129,0.22), transparent 45%), radial-gradient(circle at 85% 75%, rgba(99,102,241,0.24), transparent 50%), linear-gradient(160deg, #020617 0%, #0f172a 100%)",
    lightStyle:
      "radial-gradient(circle at 15% 20%, rgba(16,185,129,0.18), transparent 45%), radial-gradient(circle at 85% 75%, rgba(99,102,241,0.18), transparent 50%), linear-gradient(160deg, #f0fdf4 0%, #eef2ff 100%)",
  },
  midnight: {
    id: "midnight",
    name: "Midnight Slate",
    previewStyle: "linear-gradient(135deg, #0f172a 0%, #020617 100%)",
    darkStyle: "linear-gradient(180deg, #090d16 0%, #02040a 100%)",
    lightStyle: "linear-gradient(180deg, #f1f5f9 0%, #e2e8f0 100%)",
  },
  forest: {
    id: "forest",
    name: "Emerald Dusk",
    previewStyle: "linear-gradient(135deg, #022c22 0%, #064e3b 100%)",
    darkStyle:
      "radial-gradient(circle at 80% 15%, rgba(16,185,129,0.2), transparent 45%), linear-gradient(180deg, #021a14 0%, #040d0b 100%)",
    lightStyle:
      "radial-gradient(circle at 80% 15%, rgba(16,185,129,0.2), transparent 45%), linear-gradient(180deg, #ecfdf5 0%, #d1fae5 100%)",
  },
  sunset: {
    id: "sunset",
    name: "Sunset Haze",
    previewStyle: "linear-gradient(135deg, #7c2d12 0%, #4c1d95 100%)",
    darkStyle:
      "radial-gradient(circle at 20% 25%, rgba(244,63,94,0.22), transparent 45%), radial-gradient(circle at 80% 75%, rgba(245,158,11,0.18), transparent 45%), linear-gradient(160deg, #1a0b16 0%, #0c0a18 100%)",
    lightStyle:
      "radial-gradient(circle at 20% 25%, rgba(244,63,94,0.15), transparent 45%), radial-gradient(circle at 80% 75%, rgba(245,158,11,0.15), transparent 45%), linear-gradient(160deg, #fff1f2 0%, #fef3c7 100%)",
  },
  minimal: {
    id: "minimal",
    name: "Clean Minimal",
    previewStyle: "linear-gradient(135deg, #334155 0%, #1e293b 100%)",
    darkStyle: "#0b0f17",
    lightStyle: "#f8fafc",
  },
  custom: {
    id: "custom",
    name: "Custom Image",
    previewStyle: "linear-gradient(135deg, #3b82f6 0%, #8b5cf6 100%)",
    darkStyle: "#090d16",
    lightStyle: "#f8fafc",
  },
};

export interface ConnectBackgroundConfig {
  wallpaper: WallpaperPresetId;
  customImageUrl?: string;
  blurPx: number;
  dimOpacity: number;
  posX?: number;
  posY?: number;
  scale?: number;
}

export interface ThreadThemeConfig {
  wallpaper: WallpaperPresetId | "inherit";
  customImageUrl?: string;
  accent: BubbleAccentId;
  blurPx?: number;
  dimOpacity?: number;
  posX?: number;
  posY?: number;
  scale?: number;
}

export const QUICK_EMOJIS = [
  "👍", "❤️", "😂", "🔥", "😮", "😢", "🙏", "🎉",
  "✨", "💯", "🚀", "👀", "✅", "⚡", "🤝", "🫶",
  "😎", "🤔", "🥳", "🫡", "📸", "🎵", "📎", "💬",
];

export const REACTION_EMOJIS = ["👍", "❤️", "😂", "😮", "😢", "🙏", "🔥"];
