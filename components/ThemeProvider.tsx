"use client";

import { useEffect, useState } from "react";
import { useAppStore } from "@/lib/store";
import AntigravityParticles from "@/components/ui/AntigravityParticles";

export default function ThemeProvider({ children }: { children: React.ReactNode }) {
  const { theme, accentColor, glassmorphism, glassBlur, glassOpacity, wallpaper, wallpaperBlur, wallpaperOpacity, wallpaperBrightness, writingFont, codeFont, fontSize, lineHeight, letterSpacing } = useAppStore();
  const [mounted, setMounted] = useState(false);
  const [useStaticWallpaper, setUseStaticWallpaper] = useState(false);

  useEffect(() => {
    setMounted(true);
  }, []);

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
    </>
  );
}
