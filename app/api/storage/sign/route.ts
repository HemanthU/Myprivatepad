import { NextResponse } from "next/server";
import crypto from "crypto";

type ProviderName = "supabase" | "uploadthing" | "cloudinary";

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

function getAvailableProviders(): Record<ProviderName, boolean> {
  return {
    cloudinary: !!(
      cleanEnv(process.env.NEXT_PUBLIC_CLOUDINARY_CLOUD_NAME) &&
      cleanEnv(process.env.CLOUDINARY_API_KEY) &&
      cleanEnv(process.env.CLOUDINARY_API_SECRET)
    ),
    uploadthing: !!parseUploadThingApiKey(process.env.UPLOADTHING_TOKEN),
    supabase: !!(
      cleanEnv(process.env.NEXT_PUBLIC_SUPABASE_URL) &&
      cleanEnv(process.env.SUPABASE_SERVICE_ROLE_KEY)
    ),
  };
}

function getProviderOrder(fileSize: number): ProviderName[] {
  if (fileSize <= 5 * 1024 * 1024) {
    return ["supabase", "uploadthing", "cloudinary"];
  }
  if (fileSize <= 25 * 1024 * 1024) {
    return ["uploadthing", "cloudinary", "supabase"];
  }
  return ["cloudinary", "uploadthing", "supabase"];
}

async function signCloudinary(padId: string, fileId: string) {
  const cloudName = cleanEnv(process.env.NEXT_PUBLIC_CLOUDINARY_CLOUD_NAME);
  const apiKey = cleanEnv(process.env.CLOUDINARY_API_KEY);
  const apiSecret = cleanEnv(process.env.CLOUDINARY_API_SECRET);
  const timestamp = Math.floor(Date.now() / 1000);
  const folder = `padx/${padId}`;
  const publicId = fileId;

  // Cloudinary signature: alphabetical params joined with &, plus api_secret
  const toSign = `folder=${folder}&public_id=${publicId}&timestamp=${timestamp}${apiSecret}`;
  const signature = crypto.createHash("sha1").update(toSign).digest("hex");

  return {
    provider: "cloudinary" as const,
    uploadUrl: `https://api.cloudinary.com/v1_1/${cloudName}/auto/upload`,
    fields: {
      api_key: apiKey,
      timestamp: String(timestamp),
      folder,
      public_id: publicId,
      signature,
    },
  };
}

async function signSupabase(padId: string, fileId: string, fileName: string) {
  const baseUrl = cleanEnv(process.env.NEXT_PUBLIC_SUPABASE_URL).replace(/\/$/, "");
  const serviceKey = cleanEnv(process.env.SUPABASE_SERVICE_ROLE_KEY);
  const bucket = "padx-files";
  const safeName = fileName.replace(/[^a-zA-Z0-9._-]/g, "_");
  const objectPath = `${padId}/${fileId}-${safeName}`;

  const res = await fetch(
    `${baseUrl}/storage/v1/object/upload/sign/${bucket}/${objectPath}`,
    {
      method: "POST",
      headers: {
        Authorization: `Bearer ${serviceKey}`,
        apikey: serviceKey,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({}),
    }
  );

  if (!res.ok) {
    throw new Error(`Supabase sign failed (${res.status})`);
  }

  const data = await res.json();
  const signedPath = data.url || data.signedURL;
  const uploadUrl = signedPath.startsWith("http")
    ? signedPath
    : `${baseUrl}/storage/v1${signedPath.startsWith("/") ? "" : "/"}${signedPath}`;

  return {
    provider: "supabase" as const,
    uploadUrl,
    publicUrl: `${baseUrl}/storage/v1/object/public/${bucket}/${objectPath}`,
    storageKey: objectPath,
  };
}

async function signUploadThing(fileName: string, fileSize: number, fileType: string) {
  const apiKey = parseUploadThingApiKey(process.env.UPLOADTHING_TOKEN)!;

  const res = await fetch("https://api.uploadthing.com/v6/uploadFiles", {
    method: "POST",
    headers: {
      "x-uploadthing-api-key": apiKey,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({
      files: [
        {
          name: fileName,
          size: fileSize,
          type: fileType || "application/octet-stream",
        },
      ],
      acl: "public-read",
      contentDisposition: "inline",
    }),
  });

  if (!res.ok) {
    throw new Error(`UploadThing sign failed (${res.status})`);
  }

  const json = await res.json();
  const entry = json?.data?.[0];
  if (!entry?.url || !entry?.fileUrl) {
    throw new Error("UploadThing returned invalid presign payload");
  }

  return {
    provider: "uploadthing" as const,
    uploadUrl: entry.url as string,
    fields: (entry.fields || {}) as Record<string, string>,
    publicUrl: entry.fileUrl as string,
    storageKey: entry.key as string,
  };
}

export async function GET() {
  const available = getAvailableProviders();
  const status: Record<string, string> = {};

  if (available.supabase) {
    try {
      const base = cleanEnv(process.env.NEXT_PUBLIC_SUPABASE_URL).replace(/\/$/, "");
      const key = cleanEnv(process.env.SUPABASE_SERVICE_ROLE_KEY);
      const r = await fetch(`${base}/storage/v1/bucket/padx-files`, {
        headers: { Authorization: `Bearer ${key}`, apikey: key },
      });
      status.supabase = r.ok ? "working" : `error (${r.status})`;
    } catch (e: any) {
      status.supabase = `error (${e?.message || "network"})`;
    }
  } else {
    status.supabase = "missing";
  }

  if (available.uploadthing) {
    try {
      const apiKey = parseUploadThingApiKey(process.env.UPLOADTHING_TOKEN)!;
      const r = await fetch("https://api.uploadthing.com/v6/getUsageInfo", {
        method: "POST",
        headers: { "x-uploadthing-api-key": apiKey, "Content-Type": "application/json" },
        body: "{}",
      });
      status.uploadthing = r.ok ? "working" : `error (${r.status})`;
    } catch (e: any) {
      status.uploadthing = `error (${e?.message || "network"})`;
    }
  } else {
    status.uploadthing = "missing";
  }

  if (available.cloudinary) {
    try {
      const cloud = cleanEnv(process.env.NEXT_PUBLIC_CLOUDINARY_CLOUD_NAME);
      const auth = Buffer.from(
        `${cleanEnv(process.env.CLOUDINARY_API_KEY)}:${cleanEnv(process.env.CLOUDINARY_API_SECRET)}`
      ).toString("base64");
      const r = await fetch(`https://api.cloudinary.com/v1_1/${cloud}/ping`, {
        headers: { Authorization: `Basic ${auth}` },
      });
      status.cloudinary = r.ok ? "working" : `error (${r.status})`;
    } catch (e: any) {
      status.cloudinary = `error (${e?.message || "network"})`;
    }
  } else {
    status.cloudinary = "missing";
  }

  return NextResponse.json({
    providers: status,
    adminSecretConfigured: !!cleanEnv(process.env.ADMIN_SECRET),
  });
}

export async function POST(req: Request) {
  try {
    const { fileName, fileSize, fileType, padId, fileId } = await req.json();

    if (!fileName || !fileSize || !padId || !fileId) {
      return NextResponse.json({ error: "Missing required fields" }, { status: 400 });
    }

    const available = getAvailableProviders();
    const order = getProviderOrder(Number(fileSize));

    for (const candidate of order) {
      if (!available[candidate]) continue;
      try {
        if (candidate === "cloudinary") {
          return NextResponse.json(await signCloudinary(padId, fileId));
        }
        if (candidate === "supabase") {
          return NextResponse.json(await signSupabase(padId, fileId, fileName));
        }
        if (candidate === "uploadthing") {
          return NextResponse.json(
            await signUploadThing(fileName, Number(fileSize), fileType)
          );
        }
      } catch (err) {
        console.warn(`Storage provider ${candidate} sign failed, trying next:`, err);
      }
    }

    // No external provider configured or all failed -> fallback to Firestore chunking
    return NextResponse.json({ provider: "firestore" });
  } catch (err: any) {
    return NextResponse.json(
      { provider: "firestore", error: err?.message || "Sign error" },
      { status: 200 }
    );
  }
}
