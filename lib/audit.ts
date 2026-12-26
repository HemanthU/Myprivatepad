import { db } from "./firebase";
import { collection, addDoc } from "firebase/firestore";

export interface AuditLogEntry {
  id: string;
  action: string;
  padId: string;
  details: Record<string, any>;
  timestamp: string;
  actor: string;
  sessionId: string;
}

export interface AdminSessionEntry {
  id: string;
  sessionId: string;
  status: "active" | "expired" | "ended";
  startedAt: string;
  lastActivity: string;
}

const g = globalThis as unknown as {
  __padxAuditLogs?: AuditLogEntry[];
  __padxAdminSessions?: AdminSessionEntry[];
};

if (!g.__padxAuditLogs) g.__padxAuditLogs = [];
if (!g.__padxAdminSessions) g.__padxAdminSessions = [];

function scrubSensitiveData(data: any): any {
  if (!data) return {};
  const scrubbed = { ...data };
  const sensitiveKeys = ["password", "token", "jwt", "secret", "shadowKey"];

  for (const key of Object.keys(scrubbed)) {
    if (sensitiveKeys.some((sk) => key.toLowerCase().includes(sk))) {
      scrubbed[key] = "[REDACTED]";
    } else if (typeof scrubbed[key] === "object" && scrubbed[key] !== null) {
      scrubbed[key] = scrubSensitiveData(scrubbed[key]);
    }
  }
  return scrubbed;
}

export function recordAdminSessionLocal(session: AdminSessionEntry) {
  const list = g.__padxAdminSessions!;
  const idx = list.findIndex((s) => s.sessionId === session.sessionId);
  if (idx >= 0) {
    list[idx] = session;
  } else {
    list.unshift(session);
    if (list.length > 100) list.length = 100;
  }
}

export function getLocalAdminSessions(): AdminSessionEntry[] {
  return [...(g.__padxAdminSessions || [])];
}

export function getLocalAuditLogs(): AuditLogEntry[] {
  return [...(g.__padxAuditLogs || [])];
}

export async function logAdminAction(
  action: string,
  padId?: string,
  details?: any,
  sessionId?: string
) {
  const entry: AuditLogEntry = {
    id: `log_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
    action,
    padId: padId || "system",
    details: scrubSensitiveData(details),
    timestamp: new Date().toISOString(),
    actor: "Super Admin",
    sessionId: sessionId || "unknown",
  };

  g.__padxAuditLogs!.unshift(entry);
  if (g.__padxAuditLogs!.length > 300) g.__padxAuditLogs!.length = 300;

  try {
    await addDoc(collection(db, "adminAuditLogs"), {
      action: entry.action,
      padId: entry.padId,
      details: entry.details,
      timestamp: entry.timestamp,
      actor: entry.actor,
      sessionId: entry.sessionId,
    });
  } catch {
    // Firestore rule may restrict client SDK writes; local server ring buffer retains logs.
  }
}
