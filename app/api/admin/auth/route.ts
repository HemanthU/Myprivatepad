import { NextResponse } from "next/server";
import { cookies } from "next/headers";
import { signAdminToken } from "@/lib/adminAuth";
import { db } from "@/lib/firebase";
import { doc, setDoc } from "firebase/firestore";
import { logAdminAction, recordAdminSessionLocal } from "@/lib/audit";

export async function POST(req: Request) {
  try {
    const { password } = await req.json();

    // Verify using the existing shared Admin password logic
    if (password === "sams") {
      const sessionId = crypto.randomUUID();
      const now = new Date().toISOString();

      recordAdminSessionLocal({
        id: sessionId,
        sessionId,
        status: "active",
        startedAt: now,
        lastActivity: now,
      });

      // Best-effort non-blocking Firestore session/audit logging (never block login response)
      setDoc(doc(db, "adminSessions", sessionId), {
        sessionId,
        status: "active",
        startedAt: now,
        lastActivity: now,
      }).catch(() => {});

      const token = await signAdminToken(sessionId);
      const isHttps =
        req.url.startsWith("https://") ||
        req.headers.get("x-forwarded-proto") === "https";

      logAdminAction("Admin login", "system", {}, sessionId).catch(() => {});

      const response = NextResponse.json({ success: true, sessionId });
      response.cookies.set("padx_admin_token", token, {
        httpOnly: true,
        secure: isHttps,
        sameSite: "lax",
        maxAge: 60 * 60 * 24, // 24 hours
        path: "/",
      });

      return response;
    }

    return NextResponse.json({ error: "Invalid password" }, { status: 401 });
  } catch (error) {
    return NextResponse.json({ error: "Internal Server Error" }, { status: 500 });
  }
}
