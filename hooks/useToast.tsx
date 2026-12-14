"use client";

import { createContext, useContext, useState, useCallback, useRef, ReactNode } from "react";
import { CheckCircle2, XCircle, Info, Loader2 } from "lucide-react";

export type ToastType = "success" | "error" | "info" | "loading";

export type Toast = {
  id: string;
  message: string;
  type: ToastType;
  duration?: number;
};

type ToastContextType = {
  toast: (message: string, type?: ToastType, duration?: number) => void;
  dismiss: (id: string) => void;
};

const ToastContext = createContext<ToastContextType | undefined>(undefined);

export function ToastProvider({ children }: { children: ReactNode }) {
  const [toasts, setToasts] = useState<Toast[]>([]);
  const lastToastRef = useRef<{ message: string; timestamp: number }>({ message: "", timestamp: 0 });

  const toast = useCallback((message: string, type: ToastType = "info", duration: number = 3000) => {
    const now = Date.now();
    // Deduplicate rapid identical toasts within 1000ms
    if (lastToastRef.current.message === message && now - lastToastRef.current.timestamp < 1000) {
      return;
    }
    lastToastRef.current = { message, timestamp: now };

    const id = Math.random().toString(36).substring(2, 9);
    setToasts((prev) => {
      // Remove any existing identical toast before appending to prevent duplicate stacking
      const deduplicated = prev.filter((t) => t.message !== message);
      return [...deduplicated, { id, message, type, duration }];
    });

    if (duration > 0) {
      setTimeout(() => {
        setToasts((prev) => prev.filter((t) => t.id !== id));
      }, duration);
    }
  }, []);

  const dismiss = useCallback((id: string) => {
    setToasts((prev) => prev.filter((t) => t.id !== id));
  }, []);

  return (
    <ToastContext.Provider value={{ toast, dismiss }}>
      {children}
      <div className="fixed bottom-6 right-6 z-[200] flex flex-col gap-2.5 pointer-events-none max-w-sm">
        {toasts.map((t) => (
          <div
            key={t.id}
            onClick={() => dismiss(t.id)}
            className="relative overflow-hidden cursor-pointer flex items-center gap-3 glass-frosted bg-white/95 dark:bg-[#0b101b]/95 border border-slate-300/80 dark:border-white/20 shadow-2xl rounded-2xl px-4.5 py-3.5 min-w-[240px] animate-in slide-in-from-right-8 fade-in duration-200 pointer-events-auto"
          >
            {t.type === "success" && <CheckCircle2 className="text-emerald-600 dark:text-emerald-400 shrink-0" size={18} />}
            {t.type === "error" && <XCircle className="text-red-600 dark:text-red-400 shrink-0" size={18} />}
            {t.type === "info" && <Info className="text-slate-700 dark:text-white shrink-0" size={18} />}
            {t.type === "loading" && <Loader2 className="text-slate-500 dark:text-gray-400 animate-spin shrink-0" size={18} />}
            <span className="font-semibold text-xs sm:text-sm text-slate-900 dark:text-white">{t.message}</span>
            {t.duration && t.duration > 0 && (
              <div
                className="absolute bottom-0 left-0 h-[2px] bg-slate-900/30 dark:bg-white/40"
                style={{ animation: `toastShrink ${t.duration}ms linear forwards` }}
              />
            )}
          </div>
        ))}
      </div>
    </ToastContext.Provider>
  );
}

export function useToast() {
  const context = useContext(ToastContext);
  if (!context) throw new Error("useToast must be used within ToastProvider");
  return context;
}
