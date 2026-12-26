import { NextResponse } from "next/server";
import { getAdminSession } from "@/lib/adminAuth";
import { db } from "@/lib/firebase";
import { doc, getDoc, updateDoc } from "firebase/firestore";
import { logAdminAction } from "@/lib/audit";

export async function POST(req: Request) {
  const adminSession = await getAdminSession();
  
  if (!adminSession.authorized || !("sessionId" in adminSession) || !(adminSession as any).sessionId) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const sessionId = (adminSession as any).sessionId as string;

  try {
    const sessionRef = doc(db, "adminSessions", sessionId);
    const sessionDoc = await Promise.race([
      getDoc(sessionRef),
      new Promise<null>((resolve) => setTimeout(() => resolve(null), 1500)),
    ]);

    if (sessionDoc && sessionDoc.exists()) {
      const data = sessionDoc.data();
      if (data.status === "expired" || data.status === "ended") {
        return NextResponse.json({ error: "Session expired" }, { status: 401 });
      }

      updateDoc(sessionRef, {
        lastActivity: new Date().toISOString()
      }).catch(() => {});
    }
    return NextResponse.json({ success: true });
  } catch {
    // Signed JWT cookie is valid even if Firestore adminSessions is unreachable/restricted
    return NextResponse.json({ success: true });
  }
}
