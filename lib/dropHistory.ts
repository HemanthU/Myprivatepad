"use client";

export interface DropHistoryItem {
  id: string;
  direction: "sent" | "received";
  fileName: string;
  fileSize: number;
  fileType: string;
  code: string;
  timestamp: string;
  verified?: boolean;
}

const HISTORY_KEY = "padx_drop_history";
const MAX_HISTORY = 100;

export function getDropHistory(): DropHistoryItem[] {
  if (typeof window === "undefined") return [];
  try {
    const raw = localStorage.getItem(HISTORY_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

export function addDropHistory(item: Omit<DropHistoryItem, "id" | "timestamp">): DropHistoryItem[] {
  if (typeof window === "undefined") return [];
  const nextItem: DropHistoryItem = {
    ...item,
    id: Math.random().toString(36).substring(2, 10),
    timestamp: new Date().toISOString(),
  };
  const updated = [nextItem, ...getDropHistory()].slice(0, MAX_HISTORY);
  try {
    localStorage.setItem(HISTORY_KEY, JSON.stringify(updated));
  } catch {}
  return updated;
}

export function clearDropHistory() {
  if (typeof window === "undefined") return;
  localStorage.removeItem(HISTORY_KEY);
}
