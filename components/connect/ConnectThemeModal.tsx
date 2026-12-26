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
  const activePosX = isThread ? (threadConfig.posX ?? 50) : (globalConfig.posX ?? 50);
  const activePosY = isThread ? (threadConfig.posY ?? 50) : (globalConfig.posY ?? 50);
  const activeScale = isThread ? (threadConfig.scale ?? 100) : (globalConfig.scale ?? 100);
  const activeCustomUrl = isThread ? threadConfig.customImageUrl : globalConfig.customImageUrl;

  const updateField = (patch: Partial<ConnectBackgroundConfig & ThreadThemeConfig>) => {
    if (isThread) {
      onChangeThread({ ...threadConfig, ...patch });
    } else {
      onChangeGlobal({ ...globalConfig, ...patch });
    }
  };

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
        className="w-full max-w-md rounded-3xl bg-white/92 dark:bg-zinc-900/92 backdrop-blur-2xl border border-slate-900/12 dark:border-white/15 shadow-2xl overflow-hidden flex flex-col max-h-[88vh]"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="px-5 py-4 border-b border-slate-900/10 dark:border-white/10 flex items-center justify-between">
          <div className="flex items-center gap-2.5">
            <div className="p-2 rounded-xl bg-slate-900/5 dark:bg-white/10 border border-slate-900/10 dark:border-white/15">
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

          {/* Blur, Dim & X/Y Axis Controls */}
          {activeWallpaper !== "particles" && activeWallpaper !== "inherit" && (
            <div className="space-y-3 p-3.5 rounded-2xl glass-clear border border-slate-300/50 dark:border-white/10">
              {activeWallpaper === "custom" && activeCustomUrl && (
                <div className="space-y-2.5 pb-2 border-b border-white/10">
                  <div className="flex items-center justify-between text-[11px] font-bold">
                    <span>Desktop Wallpaper Position (X / Y)</span>
                    <button
                      type="button"
                      onClick={() => updateField({ posX: 50, posY: 50, scale: 100 })}
                      className="text-[10px] font-semibold text-emerald-500 hover:underline flex items-center gap-1"
                    >
                      <RotateCcw size={10} /> Center
                    </button>
                  </div>

                  {/* Interactive Drag-to-Position Preview */}
                  <div
                    className="relative h-28 w-full rounded-2xl overflow-hidden border border-white/20 cursor-crosshair select-none"
                    title="Click or drag to adjust X / Y position"
                    onMouseDown={(e) => {
                      const rect = e.currentTarget.getBoundingClientRect();
                      const updateFromEvent = (clientX: number, clientY: number) => {
                        const x = Math.max(0, Math.min(100, Math.round(((clientX - rect.left) / rect.width) * 100)));
                        const y = Math.max(0, Math.min(100, Math.round(((clientY - rect.top) / rect.height) * 100)));
                        updateField({ posX: x, posY: y });
                      };
                      updateFromEvent(e.clientX, e.clientY);
                      const onMove = (ev: MouseEvent) => updateFromEvent(ev.clientX, ev.clientY);
                      const onUp = () => {
                        window.removeEventListener("mousemove", onMove);
                        window.removeEventListener("mouseup", onUp);
                      };
                      window.addEventListener("mousemove", onMove);
                      window.addEventListener("mouseup", onUp);
                    }}
                  >
                    <div
                      className="absolute -inset-[10%] bg-cover bg-no-repeat"
                      style={{
                        backgroundImage: `url(${activeCustomUrl})`,
                        backgroundPosition: `${activePosX}% ${activePosY}%`,
                        transform: `translate(${(50 - activePosX) * 0.18}%, ${(50 - activePosY) * 0.18}%) scale(${activeScale / 100})`,
                        filter: activeBlur ? `blur(${activeBlur}px)` : undefined,
                      }}
                    />
                    <div
                      className="absolute inset-0"
                      style={{ backgroundColor: `rgba(0,0,0,${activeDim})` }}
                    />
                    <div
                      className="absolute w-3.5 h-3.5 -ml-1.5 -mt-1.5 rounded-full border-2 border-white bg-emerald-500 shadow pointer-events-none"
                      style={{ left: `${activePosX}%`, top: `${activePosY}%` }}
                    />
                  </div>

                  <div className="grid grid-cols-2 gap-3">
                    <div className="space-y-1">
                      <div className="flex justify-between text-[11px] font-semibold">
                        <span>X Axis</span>
                        <span className="font-mono">{activePosX}%</span>
                      </div>
                      <input
                        type="range"
                        min={0}
                        max={100}
                        value={activePosX}
                        onChange={(e) => updateField({ posX: Number(e.target.value) })}
                        className="w-full accent-emerald-500"
                      />
                    </div>
                    <div className="space-y-1">
                      <div className="flex justify-between text-[11px] font-semibold">
                        <span>Y Axis</span>
                        <span className="font-mono">{activePosY}%</span>
                      </div>
                      <input
                        type="range"
                        min={0}
                        max={100}
                        value={activePosY}
                        onChange={(e) => updateField({ posY: Number(e.target.value) })}
                        className="w-full accent-emerald-500"
                      />
                    </div>
                  </div>

                  <div className="space-y-1">
                    <div className="flex justify-between text-[11px] font-semibold">
                      <span>Zoom / Scale</span>
                      <span className="font-mono">{activeScale}%</span>
                    </div>
                    <input
                      type="range"
                      min={100}
                      max={200}
                      value={activeScale}
                      onChange={(e) => updateField({ scale: Number(e.target.value) })}
                      className="w-full accent-emerald-500"
                    />
                  </div>
                </div>
              )}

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
                  onChange={(e) => updateField({ blurPx: Number(e.target.value) })}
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
                  onChange={(e) => updateField({ dimOpacity: Number(e.target.value) / 100 })}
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
