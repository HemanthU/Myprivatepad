"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { doc, onSnapshot, setDoc } from "firebase/firestore";
import { db } from "@/lib/firebase";
import { useAppStore } from "@/lib/store";
import { getOrCreateLocalDevice } from "@/lib/dropDevices";
import { playDropChime, notifyDropEvent } from "@/lib/dropAlerts";
import AntigravityParticles from "@/components/ui/AntigravityParticles";
import { Radio, X } from "lucide-react";

export default function ThemeProvider({ children }: { children: React.ReactNode }) {
  const { theme, accentColor, glassmorphism, glassBlur, glassOpacity, wallpaper, wallpaperBlur, wallpaperOpacity, wallpaperBrightness, writingFont, codeFont, fontSize, lineHeight, letterSpacing } = useAppStore();
  const router = useRouter();
  const [mounted, setMounted] = useState(false);
  const [useStaticWallpaper, setUseStaticWallpaper] = useState(false);
  const [globalIncomingDrop, setGlobalIncomingDrop] = useState<{
    code: string;
    fromName: string;
    fileName: string;
    deviceId: string;
  } | null>(null);

  useEffect(() => {
    setMounted(true);
  }, []);

  // Global Incoming Drop listener across every PadX page (Home, Pads, Settings, Drop)
  useEffect(() => {
    if (!mounted) return;
    const dev = getOrCreateLocalDevice();
    if (!dev.deviceId) return;
    const devRef = doc(db, "padSettings", `drop_device_${dev.deviceId}`);
    const unsub = onSnapshot(devRef, (snap) => {
      const data = snap.data();
      if (data?.incomingDrop?.code) {
        setGlobalIncomingDrop({ ...data.incomingDrop, deviceId: dev.deviceId });
        playDropChime("incoming");
        notifyDropEvent(
          `Incoming Drop from ${data.incomingDrop.fromName}`,
          data.incomingDrop.fileName
        );
      } else {
        setGlobalIncomingDrop(null);
      }
    });
    return () => unsub();
  }, [mounted]);

  useEffect(() => {
    if (!mounted) return;

    const root = document.documentElement;
    
    // Apply theme
    root.setAttribute("data-theme", theme);
    
    // In Tailwind v4, we use the .dark class for basic dark mode
    if (['dark', 'amoled', 'dracula', 'cyberpunk'].includes(theme)) {
      root.classList.add("dark");
    } else {
      root.classList.remove("dark");
    }

    // Apply accent color (pure white default, eliminate old blue/red cache)
    const effectiveAccent = (!accentColor || accentColor === "#0284c7" || accentColor === "#38bdf8" || accentColor === "#3b82f6" || accentColor === "#ef4444" || accentColor.toLowerCase().includes("blue") || accentColor.toLowerCase().includes("sky") || accentColor.toLowerCase().includes("red")) ? "#ffffff" : accentColor;
    root.style.setProperty("--color-accent", effectiveAccent);
    
    // Apply Glassmorphism
    if (glassmorphism) {
      root.style.setProperty("--glass-blur", `${glassBlur}px`);
      root.style.setProperty("--glass-opacity", `${glassOpacity}`);
      root.classList.add("glass-mode");
    } else {
      root.style.removeProperty("--glass-blur");
      root.style.removeProperty("--glass-opacity");
      root.classList.remove("glass-mode");
    }

    // Apply Typography
    root.style.setProperty("--font-writing", `"${writingFont}", sans-serif`);
    root.style.setProperty("--font-code", `"${codeFont}", monospace`);
    root.style.setProperty("--app-font-size", `${fontSize}px`);
    root.style.setProperty("--app-line-height", `${lineHeight}`);
    root.style.setProperty("--app-letter-spacing", `${letterSpacing}px`);
    if (wallpaper) {
      root.classList.add("has-wallpaper");
    } else {
      root.classList.remove("has-wallpaper");
    }

  }, [mounted, theme, accentColor, glassmorphism, glassBlur, glassOpacity, wallpaper, writingFont, codeFont, fontSize, lineHeight, letterSpacing]);

  if (!mounted) return <>{children}</>;

  const isDarkTheme = ["dark", "amoled", "nord", "dracula", "catppuccin", "cyberpunk"].includes(theme);

  return (
    <>
      {/* Dynamic Antigravity Particles on fast connections, falling back to static wallpaper on slow/low-power devices */}
      {!useStaticWallpaper && (
        <AntigravityParticles
          isDark={isDarkTheme}
          onFallbackStatic={() => setUseStaticWallpaper(true)}
        />
      )}
      {wallpaper && (
        <div 
          className="fixed inset-0 z-0 pointer-events-none w-full h-full bg-cover bg-center bg-no-repeat transition-all duration-500"
          style={{ 
            backgroundImage: `url(${wallpaper})`,
            filter: `blur(${wallpaperBlur}px) brightness(${wallpaperBrightness}%)`,
            opacity: useStaticWallpaper ? wallpaperOpacity / 100 : (wallpaperOpacity / 100) * 0.45
          }}
        />
      )}
      <div className="relative z-[1]">{children}</div>
      {globalIncomingDrop && (
        <div className="fixed top-4 left-1/2 -translate-x-1/2 z-[160] w-[92%] max-w-md glass-frosted border border-emerald-500/40 rounded-2xl p-3.5 flex items-center justify-between gap-3 shadow-2xl animate-in fade-in slide-in-from-top-2">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="p-2 rounded-xl bg-emerald-500/15 text-emerald-500 shrink-0">
              <Radio size={16} className="animate-pulse" />
            </div>
            <div className="min-w-0">
              <p className="text-xs font-extrabold truncate">
                {globalIncomingDrop.fromName} → {globalIncomingDrop.fileName}
              </p>
              <p className="text-[10px] font-mono text-emerald-500">Incoming PadX Drop</p>
            </div>
          </div>
          <div className="flex items-center gap-1.5 shrink-0">
            <button
              type="button"
              onClick={async () => {
                const { code, deviceId } = globalIncomingDrop;
                setGlobalIncomingDrop(null);
                await setDoc(
                  doc(db, "padSettings", `drop_device_${deviceId}`),
                  { incomingDrop: null },
                  { merge: true }
                ).catch(() => {});
                router.push(`/drop/${code}`);
              }}
              className="px-3 py-1.5 rounded-xl bg-emerald-500 text-white text-xs font-bold hover:bg-emerald-600"
            >
              Accept
            </button>
            <button
              type="button"
              onClick={async () => {
                const { deviceId } = globalIncomingDrop;
                setGlobalIncomingDrop(null);
                await setDoc(
                  doc(db, "padSettings", `drop_device_${deviceId}`),
                  { incomingDrop: null },
                  { merge: true }
                ).catch(() => {});
              }}
              className="p-1.5 rounded-xl glass-clear text-slate-400 hover:text-foreground"
            >
              <X size={14} />
            </button>
          </div>
        </div>
      )}
    </>
  );
}
