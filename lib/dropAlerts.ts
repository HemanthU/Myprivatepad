"use client";

const MUTED_KEY = "padx_drop_muted";

export function isDropMuted(): boolean {
  if (typeof window === "undefined") return false;
  return localStorage.getItem(MUTED_KEY) === "true";
}

export function setDropMuted(muted: boolean) {
  if (typeof window === "undefined") return;
  localStorage.setItem(MUTED_KEY, String(muted));
}

/** Play a subtle Web Audio API chime (no external MP3 needed, respects mute toggle). */
export function playDropChime(kind: "incoming" | "complete" = "complete") {
  if (typeof window === "undefined" || isDropMuted()) return;
  try {
    const AudioCtx = window.AudioContext || (window as any).webkitAudioContext;
    if (!AudioCtx) return;
    const ctx = new AudioCtx();
    const now = ctx.currentTime;

    const freqs = kind === "incoming" ? [587.33, 880] : [523.25, 659.25, 783.99];
    freqs.forEach((freq, idx) => {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = "sine";
      osc.frequency.setValueAtTime(freq, now + idx * 0.09);
      gain.gain.setValueAtTime(0.001, now + idx * 0.09);
      gain.gain.exponentialRampToValueAtTime(0.08, now + idx * 0.09 + 0.02);
      gain.gain.exponentialRampToValueAtTime(0.001, now + idx * 0.09 + 0.22);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(now + idx * 0.09);
      osc.stop(now + idx * 0.09 + 0.24);
    });
  } catch {}
}

export async function requestDropNotificationPermission(): Promise<boolean> {
  if (typeof window === "undefined" || !("Notification" in window)) return false;
  if (Notification.permission === "granted") return true;
  if (Notification.permission === "denied") return false;
  try {
    const res = await Notification.requestPermission();
    return res === "granted";
  } catch {
    return false;
  }
}

export function notifyDropEvent(title: string, body: string) {
  if (typeof window === "undefined" || !("Notification" in window)) return;
  if (Notification.permission === "granted" && document.hidden) {
    try {
      new Notification(title, { body, icon: "/icon.png" });
    } catch {}
  }
}

export async function acquireWakeLock(): Promise<WakeLockSentinel | null> {
  try {
    if (typeof navigator !== "undefined" && "wakeLock" in navigator) {
      return await (navigator as any).wakeLock.request("screen");
    }
  } catch {}
  return null;
}
