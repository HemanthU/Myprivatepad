import { NextResponse } from "next/server";
import { getAdminSession } from "@/lib/adminAuth";
import { getLocalAdminSessions, getLocalAuditLogs } from "@/lib/audit";
import { db } from "@/lib/firebase";
import { collection, getDocs, query, orderBy, limit } from "firebase/firestore";

export async function GET(req: Request) {
  const adminSession = await getAdminSession();
  if (!adminSession.authorized) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const url = new URL(req.url);
  const type = url.searchParams.get("type") || "logs";
  const limitCount = Math.min(parseInt(url.searchParams.get("limit") || "200", 10), 500);

  if (type === "sessions") {
    let remote: any[] = [];
    try {
      const sessionsQuery = query(
        collection(db, "adminSessions"),
        orderBy("startedAt", "desc"),
        limit(limitCount)
      );
      const snap = await Promise.race([
        getDocs(sessionsQuery),
        new Promise<null>((resolve) => setTimeout(() => resolve(null), 1500)),
      ]);
      if (snap) {
        remote = snap.docs.map((d) => ({ id: d.id, ...d.data() }));
      }
    } catch {}

    const local = getLocalAdminSessions();
    const seen = new Set(remote.map((s) => s.sessionId || s.id));
    const merged = [...remote, ...local.filter((s) => !seen.has(s.sessionId))].slice(0, limitCount);
    return NextResponse.json({ sessions: merged });
  }

  let remoteLogs: any[] = [];
  try {
    const logsQuery = query(
      collection(db, "adminAuditLogs"),
      orderBy("timestamp", "desc"),
      limit(limitCount)
    );
    const snap = await Promise.race([
      getDocs(logsQuery),
      new Promise<null>((resolve) => setTimeout(() => resolve(null), 1500)),
    ]);
    if (snap) {
      remoteLogs = snap.docs.map((d) => ({ id: d.id, ...d.data() }));
    }
  } catch {}

  const localLogs = getLocalAuditLogs();
  const mergedLogs = [...localLogs, ...remoteLogs]
    .sort((a, b) => new Date(b.timestamp).getTime() - new Date(a.timestamp).getTime())
    .slice(0, limitCount);
  return NextResponse.json({ logs: mergedLogs });
}
