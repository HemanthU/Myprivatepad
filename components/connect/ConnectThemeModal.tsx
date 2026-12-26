"use client";

import React, { useRef } from "react";
import {
  BUBBLE_ACCENTS,
  BubbleAccentId,
  ConnectBackgroundConfig,
  ThreadThemeConfig,
  WALLPAPER_PRESETS,
  WallpaperPresetId,
} from "@/lib/connectThemes";
import { compressImageFile, uint8ToBase64 } from "@/lib/fileUtils";
import { Image as ImageIcon, Palette, RotateCcw, Sparkles, Upload, X } from "lucide-react";

interface ConnectThemeModalProps {
  open: boolean;
  mode: "global" | "thread";
  threadName?: string;
  globalConfig: ConnectBackgroundConfig;
  threadConfig?: ThreadThemeConfig;
  onClose: () => void;
  onChangeGlobal: (next: ConnectBackgroundConfig) => void;
  onChangeThread?: (next: ThreadThemeConfig) => void;
  onResetThread?: () => void;
}

export default function ConnectThemeModal({
  open,
  mode,
  threadName,
  globalConfig,
  threadConfig,
  onClose,
  onChangeGlobal,
  onChangeThread,
  onResetThread,
}: ConnectThemeModalProps) {
  const fileRef = useRef<HTMLInputElement>(null);

  if (!open) return null;

  const isThread = mode === "thread" && threadConfig && onChangeThread;
  const activeWallpaper = isThread ? threadConfig.wallpaper : globalConfig.wallpaper;
  const activeBlur = isThread ? (threadConfig.blurPx ?? 0) : globalConfig.blurPx;
  const activeDim = isThread ? (threadConfig.dimOpacity ?? 0.25) : globalConfig.dimOpacity;
  const activeCustomUrl = isThread ? threadConfig.customImageUrl : globalConfig.customImageUrl;

  const handleImageUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const raw = e.target.files?.[0];
    e.target.value = "";
    if (!raw) return;
    try {
      const compressed = await compressImageFile(raw, 1600, 0.8);
      const b64 = uint8ToBase64(new Uint8Array(await compressed.arrayBuffer()));
      const dataUrl = `data:${compressed.type || "image/jpeg"};base64,${b64}`;
      if (isThread) {
        onChangeThread({
          ...threadConfig,
          wallpaper: "custom",
          customImageUrl: dataUrl,
        });
      } else {
        onChangeGlobal({
          ...globalConfig,
          wallpaper: "custom",
          customImageUrl: dataUrl,
        });
      }
    } catch {}
  };

  const presetEntries = Object.values(WALLPAPER_PRESETS).filter((p) => p.id !== "custom");

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/60 backdrop-blur-sm"
      onClick={onClose}
    >
      <div
        className="w-full max-w-md rounded-3xl glass-frosted border border-slate-300/70 dark:border-white/20 shadow-2xl overflow-hidden flex flex-col max-h-[88vh]"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="px-5 py-4 border-b border-slate-300/50 dark:border-white/10 flex items-center justify-between">
          <div className="flex items-center gap-2.5">
            <div className="p-2 rounded-xl glass-clear border border-white/15">
              {isThread ? <Palette size={16} /> : <Sparkles size={16} />}
            </div>
            <div>
              <h3 className="text-sm font-extrabold">
                {isThread ? `Chat Theme • ${threadName || "Thread"}` : "Connect Appearance"}
              </h3>
              <p className="text-[11px] text-slate-500 dark:text-gray-400">
                {isThread
                  ? "Customize this conversation's bubbles & wallpaper"
                  : "Global background, particles & custom wallpaper"}
              </p>
            </div>
          </div>
          <button
            onClick={onClose}
            className="p-1.5 rounded-full glass-clear hover:glass-frosted border border-white/15"
          >
            <X size={15} />
          </button>
        </div>

        <div className="p-5 overflow-y-auto space-y-5">
          {/* Bubble Accent Picker (Thread mode) */}
          {isThread && (
            <div className="space-y-2.5">
              <div className="flex items-center justify-between">
                <span className="text-xs font-bold uppercase tracking-wider text-slate-500 dark:text-gray-400">
                  Bubble Accent Theme
                </span>
                {onResetThread && (
                  <button
                    onClick={onResetThread}
                    className="text-[11px] font-semibold flex items-center gap-1 text-slate-500 hover:text-foreground"
                  >
                    <RotateCcw size={11} /> Reset
                  </button>
                )}
              </div>
              <div className="grid grid-cols-3 gap-2">
                {Object.values(BUBBLE_ACCENTS).map((accent) => {
                  const selected = threadConfig.accent === accent.id;
                  return (
                    <button
                      key={accent.id}
                      onClick={() =>
                        onChangeThread({ ...threadConfig, accent: accent.id as BubbleAccentId })
                      }
                      className={`p-2.5 rounded-2xl border text-left transition flex items-center gap-2 ${
                        selected
                          ? "border-emerald-500 bg-emerald-500/10 shadow-sm"
                          : "glass-clear border-slate-300/60 dark:border-white/15 hover:glass-frosted"
                      }`}
                    >
                      <span
                        className="w-4 h-4 rounded-full shrink-0 border border-white/30"
                        style={{ backgroundColor: accent.swatch }}
                      />
                      <span className="text-[11px] font-bold truncate">{accent.name.split(" ")[1] || accent.name}</span>
                    </button>
                  );
                })}
              </div>
            </div>
          )}

          {/* Wallpaper Presets */}
          <div className="space-y-2.5">
            <span className="text-xs font-bold uppercase tracking-wider text-slate-500 dark:text-gray-400">
              {isThread ? "Chat Wallpaper" : "Global Background"}
            </span>
            <div className="grid grid-cols-2 sm:grid-cols-3 gap-2.5">
              {isThread && (
                <button
                  onClick={() => onChangeThread({ ...threadConfig, wallpaper: "inherit" })}
                  className={`p-2 rounded-2xl border text-left transition space-y-1.5 ${
                    activeWallpaper === "inherit"
                      ? "border-emerald-500 ring-1 ring-emerald-500/40"
                      : "border-slate-300/60 dark:border-white/15 glass-clear"
                  }`}
                >
                  <div className="h-12 rounded-xl bg-gradient-to-br from-slate-500/30 to-slate-800/40 border border-white/10 flex items-center justify-center text-[10px] font-mono">
                    GLOBAL
                  </div>
                  <p className="text-[11px] font-bold truncate">Use Global</p>
                </button>
              )}

              {presetEntries.map((preset) => {
                const selected = activeWallpaper === preset.id;
                return (
                  <button
                    key={preset.id}
                    onClick={() => {
                      if (isThread) {
                        onChangeThread({ ...threadConfig, wallpaper: preset.id as WallpaperPresetId });
                      } else {
                        onChangeGlobal({ ...globalConfig, wallpaper: preset.id as WallpaperPresetId });
                      }
                    }}
                    className={`p-2 rounded-2xl border text-left transition space-y-1.5 ${
                      selected
                        ? "border-emerald-500 ring-1 ring-emerald-500/40"
                        : "border-slate-300/60 dark:border-white/15 glass-clear"
                    }`}
                  >
                    <div
                      className="h-12 rounded-xl border border-white/15"
                      style={{ background: preset.previewStyle }}
                    />
                    <p className="text-[11px] font-bold truncate">{preset.name}</p>
                  </button>
                );
              })}
            </div>
          </div>

          {/* Custom Image Upload */}
          <div className="space-y-2">
            <input
              ref={fileRef}
              type="file"
              accept="image/*"
              className="hidden"
              onChange={handleImageUpload}
            />
            <div className="flex items-center gap-2">
              <button
                onClick={() => fileRef.current?.click()}
                className="flex-1 py-2.5 px-3 rounded-2xl glass-clear hover:glass-frosted border border-slate-300/70 dark:border-white/20 text-xs font-bold flex items-center justify-center gap-2"
              >
                <Upload size={14} /> Upload Custom Wallpaper
              </button>
              {activeCustomUrl && (
                <button
                  onClick={() => {
                    if (isThread) {
                      onChangeThread({ ...threadConfig, wallpaper: "custom" });
                    } else {
                      onChangeGlobal({ ...globalConfig, wallpaper: "custom" });
                    }
                  }}
                  className={`p-2.5 rounded-2xl border ${
                    activeWallpaper === "custom"
                      ? "border-emerald-500 bg-emerald-500/15"
                      : "glass-clear border-white/15"
                  }`}
                  title="Use uploaded image"
                >
                  <ImageIcon size={14} />
                </button>
              )}
            </div>
          </div>

          {/* Blur & Dim Sliders */}
          {activeWallpaper !== "particles" && activeWallpaper !== "inherit" && (
            <div className="space-y-3 p-3.5 rounded-2xl glass-clear border border-slate-300/50 dark:border-white/10">
              <div className="space-y-1">
                <div className="flex justify-between text-[11px] font-semibold">
                  <span>Wallpaper Blur</span>
                  <span className="font-mono">{activeBlur}px</span>
                </div>
                <input
                  type="range"
                  min={0}
                  max={20}
                  value={activeBlur}
                  onChange={(e) => {
                    const val = Number(e.target.value);
                    if (isThread) onChangeThread({ ...threadConfig, blurPx: val });
                    else onChangeGlobal({ ...globalConfig, blurPx: val });
                  }}
                  className="w-full accent-emerald-500"
                />
              </div>
              <div className="space-y-1">
                <div className="flex justify-between text-[11px] font-semibold">
                  <span>Dim Overlay</span>
                  <span className="font-mono">{Math.round(activeDim * 100)}%</span>
                </div>
                <input
                  type="range"
                  min={0}
                  max={85}
                  value={Math.round(activeDim * 100)}
                  onChange={(e) => {
                    const val = Number(e.target.value) / 100;
                    if (isThread) onChangeThread({ ...threadConfig, dimOpacity: val });
                    else onChangeGlobal({ ...globalConfig, dimOpacity: val });
                  }}
                  className="w-full accent-emerald-500"
                />
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
