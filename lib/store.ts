import { create } from 'zustand';
import { persist } from 'zustand/middleware';

export type ThemeType = 'light' | 'dark' | 'amoled' | 'glass' | 'nord' | 'dracula' | 'solarized' | 'catppuccin' | 'cyberpunk';
export type EditorThemeType = 'dark' | 'light';

export interface AppSettings {
  // Appearance (Page Theme)
  theme: ThemeType;
  // Independent Editor Theme (Dark vs Light canvas)
  editorTheme: EditorThemeType;
  accentColor: string;
  
  // Glassmorphism
  glassmorphism: boolean;
  glassBlur: number;
  glassOpacity: number;
  
  // Wallpapers
  wallpaper: string | null;
  wallpaperBlur: number;
  wallpaperOpacity: number;
  wallpaperBrightness: number;

  // Fonts
  writingFont: string;
  codeFont: string;
  fontSize: number;
  lineHeight: number;
  letterSpacing: number;

  // Editor Layout
  layout: 'editor-only' | 'split-vertical' | 'split-horizontal' | 'preview-only';
  wordWrap: boolean;
  minimap: boolean;

  // Actions
  setTheme: (theme: ThemeType) => void;
  setEditorTheme: (editorTheme: EditorThemeType) => void;
  setAccentColor: (color: string) => void;
  setGlassmorphism: (enabled: boolean) => void;
  updateGlassSettings: (blur: number, opacity: number) => void;
  setWallpaper: (url: string | null) => void;
  updateWallpaperSettings: (blur: number, opacity: number, brightness: number) => void;
  updateFonts: (writing: string, code: string) => void;
  updateTypography: (size: number, lineH: number, letterS: number) => void;
  setLayout: (layout: AppSettings['layout']) => void;
  updateEditorOptions: (wrap: boolean, showMinimap: boolean) => void;
}

export const useAppStore = create<AppSettings>()(
  persist(
    (set) => ({
      theme: 'dark',
      editorTheme: 'dark',
      accentColor: '#ffffff', // Crisp white
      
      glassmorphism: true,
      glassBlur: 16,
      glassOpacity: 0.65,
      
      wallpaper: '/bg-padx.jpg',
      wallpaperBlur: 2,
      wallpaperOpacity: 45,
      wallpaperBrightness: 85,

      writingFont: 'Inter',
      codeFont: 'JetBrains Mono',
      fontSize: 20,
      lineHeight: 1.65,
      letterSpacing: 0,

      layout: 'editor-only',
      wordWrap: true,
      minimap: false,

      setTheme: (theme) => set({ theme }),
      setEditorTheme: (editorTheme) => set({ editorTheme }),
      setAccentColor: (color) => set({ accentColor: color }),
      setGlassmorphism: (enabled) => set({ glassmorphism: enabled }),
      updateGlassSettings: (blur, opacity) => set({ glassBlur: blur, glassOpacity: opacity }),
      setWallpaper: (url) => set({ wallpaper: url }),
      updateWallpaperSettings: (blur, opacity, brightness) => set({ wallpaperBlur: blur, wallpaperOpacity: opacity, wallpaperBrightness: brightness }),
      updateFonts: (writing, code) => set({ writingFont: writing, codeFont: code }),
      updateTypography: (size, lineH, letterS) => set({ fontSize: size, lineHeight: lineH, letterSpacing: letterS }),
      setLayout: (layout) => set({ layout }),
      updateEditorOptions: (wrap, showMinimap) => set({ wordWrap: wrap, minimap: showMinimap }),
    }),
    {
      name: 'padx-settings',
      version: 4,
      migrate: (persistedState: any, version: number) => {
        if (version < 4 || !persistedState) {
          return {
            ...persistedState,
            editorTheme: persistedState?.editorTheme || 'dark',
            accentColor: '#ffffff',
            fontSize: 20,
            lineHeight: 1.65,
            wallpaper: persistedState?.wallpaper ?? '/bg-padx.jpg',
            wallpaperBlur: persistedState?.wallpaper ? persistedState.wallpaperBlur : 2,
            wallpaperOpacity: persistedState?.wallpaper ? persistedState.wallpaperOpacity : 45,
            wallpaperBrightness: persistedState?.wallpaper ? persistedState.wallpaperBrightness : 85,
          };
        }
        return persistedState;
      },
    }
  )
);
