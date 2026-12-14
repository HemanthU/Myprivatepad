import { NextResponse } from "next/server";
import { cookies } from "next/headers";
import { signAdminToken } from "@/lib/adminAuth";
import { db } from "@/lib/firebase";
import { doc, setDoc } from "firebase/firestore";
import { logAdminAction } from "@/lib/audit";

export async function POST(req: Request) {
  try {
    const { password } = await req.json();

    // Verify using the existing shared Admin password logic
    if (password === "sams") {
      const sessionId = crypto.randomUUID();
      const now = new Date().toISOString();

      // Best-effort Firestore session/audit logging (don't block login if rules deny client SDK)
      try {
        await setDoc(doc(db, "adminSessions", sessionId), {
          sessionId,
          status: "active",
          startedAt: now,
          lastActivity: now,
        });
      } catch {
        // JWT cookie remains the authoritative session
      }

      const token = await signAdminToken(sessionId);
      const isHttps =
        req.url.startsWith("https://") ||
        req.headers.get("x-forwarded-proto") === "https";

      const cookieStore = await cookies();
      cookieStore.set("padx_admin_token", token, {
        httpOnly: true,
        secure: isHttps,
        sameSite: "lax",
        maxAge: 60 * 60 * 24, // 24 hours
        path: "/",
      });

      logAdminAction("Admin login", "system", {}, sessionId).catch(() => {});

      return NextResponse.json({ success: true, sessionId });
    }

    return NextResponse.json({ error: "Invalid password" }, { status: 401 });
  } catch (error) {
    return NextResponse.json({ error: "Internal Server Error" }, { status: 500 });
  }
}
