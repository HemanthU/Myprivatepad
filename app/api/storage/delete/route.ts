import { NextResponse } from "next/server";
import crypto from "crypto";

function cleanEnv(val?: string): string {
  return (val || "").replace(/\\n/g, "").trim();
}

function parseUploadThingApiKey(token?: string): string | null {
  const cleaned = cleanEnv(token);
  if (!cleaned) return null;
  try {
    const decoded = JSON.parse(Buffer.from(cleaned, "base64").toString("utf8"));
    return cleanEnv(decoded?.apiKey) || null;
  } catch {
    return cleaned.startsWith("sk_") ? cleaned : null;
  }
}

export async function POST(req: Request) {
  try {
    const { storageProvider, storageKey } = await req.json();
    if (!storageProvider || !storageKey) {
      return NextResponse.json({ ok: true });
    }

    if (storageProvider === "supabase") {
      const baseUrl = cleanEnv(process.env.NEXT_PUBLIC_SUPABASE_URL).replace(/\/$/, "");
      const serviceKey = cleanEnv(process.env.SUPABASE_SERVICE_ROLE_KEY);
      if (baseUrl && serviceKey) {
        await fetch(`${baseUrl}/storage/v1/object/padx-files/${storageKey}`, {
          method: "DELETE",
          headers: {
            Authorization: `Bearer ${serviceKey}`,
            apikey: serviceKey,
          },
        }).catch(() => {});
      }
    } else if (storageProvider === "uploadthing") {
      const apiKey = parseUploadThingApiKey(process.env.UPLOADTHING_TOKEN);
      if (apiKey) {
        await fetch("https://api.uploadthing.com/v6/deleteFiles", {
          method: "POST",
          headers: {
            "x-uploadthing-api-key": apiKey,
            "Content-Type": "application/json",
          },
          body: JSON.stringify({ fileKeys: [storageKey] }),
        }).catch(() => {});
      }
    } else if (storageProvider === "cloudinary") {
      const cloudName = cleanEnv(process.env.NEXT_PUBLIC_CLOUDINARY_CLOUD_NAME);
      const apiKey = cleanEnv(process.env.CLOUDINARY_API_KEY);
      const apiSecret = cleanEnv(process.env.CLOUDINARY_API_SECRET);
      if (cloudName && apiKey && apiSecret) {
        const timestamp = Math.floor(Date.now() / 1000);
        const toSign = `public_id=${storageKey}&timestamp=${timestamp}${apiSecret}`;
        const signature = crypto.createHash("sha1").update(toSign).digest("hex");

        for (const resourceType of ["image", "video", "raw"]) {
          const form = new URLSearchParams({
            public_id: storageKey,
            api_key: apiKey,
            timestamp: String(timestamp),
            signature,
          });
          const res = await fetch(
            `https://api.cloudinary.com/v1_1/${cloudName}/${resourceType}/destroy`,
            { method: "POST", body: form }
          ).catch(() => null);
          if (res?.ok) break;
        }
      }
    }

    return NextResponse.json({ ok: true });
  } catch {
    return NextResponse.json({ ok: false }, { status: 200 });
  }
}
