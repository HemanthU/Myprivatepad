import { doc, getDoc } from "firebase/firestore";
import { db } from "@/lib/firebase";
import JSZip from "jszip";

export const CHUNK_SIZE = 700 * 1024;
// Max cloud file size: 200MB (P2P Beam supports unlimited file size)
export const MAX_FILE_SIZE = 200 * 1024 * 1024;
// 24 hours retention for Recently Deleted bin
export const TRASH_RETENTION_MS = 24 * 60 * 60 * 1000;

/** WebRTC ICE configuration with STUN + TURN relay fallback for strict NAT/Wi-Fi */
export const DROP_ICE_SERVERS: RTCConfiguration = {
  iceServers: [
    { urls: "stun:stun.l.google.com:19302" },
    { urls: "stun:stun1.l.google.com:19302" },
    ...(process.env.NEXT_PUBLIC_TURN_URL
      ? [
          {
            urls: process.env.NEXT_PUBLIC_TURN_URL,
            username: process.env.NEXT_PUBLIC_TURN_USER || "",
            credential: process.env.NEXT_PUBLIC_TURN_CRED || "",
          },
        ]
      : [
          {
            urls: "turn:openrelay.metered.ca:80",
            username: "openrelayproject",
            credential: "openrelayproject",
          },
          {
            urls: "turn:openrelay.metered.ca:443?transport=tcp",
            username: "openrelayproject",
            credential: "openrelayproject",
          },
        ]),
  ],
};

export type StorageProvider =
  | "firestore-inline"
  | "firestore-chunked"
  | "supabase"
  | "uploadthing"
  | "cloudinary";

export type FileMetadata = {
  fileId: string;
  padId: string;
  fileName: string;
  fileType: string;
  fileSize: number;
  uploadedAt: string;
  storagePath: string;
  storageProvider?: StorageProvider;
  storageKey?: string;
  downloadUrl: string;
  isEncrypted: boolean;
  isBurnAfterRead: boolean;
  totalViews: number;
  totalDownloads: number;
  isFavorite?: boolean;
  tags?: string[];
  chunkCount?: number;
  deletedAt?: string | null;
  expiresAt?: string | null;
};

/** Exponential-backoff retry helper for resilient chunk uploads & downloads */
export async function withRetry<T>(
  fn: () => Promise<T>,
  retries: number = 3,
  baseDelayMs: number = 300
): Promise<T> {
  let lastError: unknown;
  for (let attempt = 0; attempt <= retries; attempt++) {
    try {
      return await fn();
    } catch (err) {
      lastError = err;
      if (attempt < retries) {
        await new Promise((r) => setTimeout(r, baseDelayMs * Math.pow(2, attempt)));
      }
    }
  }
  throw lastError;
}

/** Client-side image compression via Canvas before chunking */
export async function compressImageFile(file: File, maxDim = 1920, quality = 0.82): Promise<File> {
  if (!file.type.startsWith("image/") || file.type === "image/svg+xml" || file.type === "image/gif") {
    return file;
  }
  if (file.size < 250 * 1024) return file; // Already small (<250KB)

  return new Promise((resolve) => {
    const img = new Image();
    const url = URL.createObjectURL(file);
    img.onload = () => {
      URL.revokeObjectURL(url);
      let { width, height } = img;
      if (width > maxDim || height > maxDim) {
        if (width >= height) {
          height = Math.round((height * maxDim) / width);
          width = maxDim;
        } else {
          width = Math.round((width * maxDim) / height);
          height = maxDim;
        }
      }
      const canvas = document.createElement("canvas");
      canvas.width = width;
      canvas.height = height;
      const ctx = canvas.getContext("2d");
      if (!ctx) {
        resolve(file);
        return;
      }
      ctx.drawImage(img, 0, 0, width, height);
      const outType = file.type === "image/png" ? "image/webp" : "image/jpeg";
      canvas.toBlob(
        (blob) => {
          if (!blob || blob.size >= file.size) {
            resolve(file);
            return;
          }
          const ext = outType === "image/webp" ? ".webp" : ".jpg";
          const baseName = file.name.replace(/\.[^.]+$/, "");
          resolve(new File([blob], `${baseName}${ext}`, { type: outType }));
        },
        outType,
        quality
      );
    };
    img.onerror = () => {
      URL.revokeObjectURL(url);
      resolve(file);
    };
    img.src = url;
  });
}

export type SharedFileLink = {
  id: string;
  padId?: string;
  fileId?: string;
  fileIds?: string[];
  fileName?: string;
  createdAt: string;
  expiresAt?: string | null;
  maxViews?: number | null;
  views?: number;
  used?: boolean;
  revoked?: boolean;
  passcodeHash?: string | null;
};

export type PptxSlide = {
  slideNumber: number;
  title: string;
  paragraphs: string[];
  images?: string[];
};

export type FileCategory =
  | "image"
  | "audio"
  | "video"
  | "pdf"
  | "office"
  | "text"
  | "archive"
  | "other";

/** High-speed buffered base64 encoder — 100x faster than 1-byte concatenation */
export function uint8ToBase64(bytes: Uint8Array): string {
  const CHUNK_BATCH = 0x8000;
  let binary = "";
  for (let i = 0; i < bytes.length; i += CHUNK_BATCH) {
    binary += String.fromCharCode.apply(
      null,
      bytes.subarray(i, i + CHUNK_BATCH) as unknown as number[]
    );
  }
  return btoa(binary);
}

/** Direct high-speed base64 to typed array decoder */
export function base64ToUint8(base64: string): Uint8Array {
  const binary = atob(base64);
  const len = binary.length;
  const bytes = new Uint8Array(len);
  for (let i = 0; i < len; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes;
}

export function formatSize(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

/** Format estimated remaining transfer time from remaining bytes and MB/s speed */
export function formatEta(remainingBytes: number, speedMBps: number): string {
  if (remainingBytes <= 0 || speedMBps <= 0.01) return "";
  const secs = Math.ceil(remainingBytes / (speedMBps * 1024 * 1024));
  if (secs < 60) return `~${secs}s left`;
  const mins = Math.floor(secs / 60);
  const remSecs = secs % 60;
  return `~${mins}m ${remSecs}s left`;
}

export function getFileCategory(type: string, fileName: string = ""): FileCategory {
  const ext = fileName ? fileName.split(".").pop()?.toLowerCase() || "" : "";
  const lowerType = (type || "").toLowerCase();

  if (
    lowerType.startsWith("image/") ||
    ["jpg", "jpeg", "png", "gif", "webp", "svg", "bmp", "ico", "avif"].includes(ext)
  ) {
    return "image";
  }
  if (
    lowerType.startsWith("audio/") ||
    lowerType.includes("mpeg") ||
    lowerType.includes("ogg") ||
    lowerType.includes("flac") ||
    lowerType.includes("wav") ||
    ["mp3", "wav", "m4a", "aac", "ogg", "flac", "wma", "opus"].includes(ext)
  ) {
    return "audio";
  }
  if (
    lowerType.startsWith("video/") ||
    lowerType.includes("mp4") ||
    lowerType.includes("webm") ||
    lowerType.includes("quicktime") ||
    ["mp4", "webm", "mov", "mkv", "avi", "m4v", "wmv", "flv"].includes(ext)
  ) {
    return "video";
  }
  if (lowerType === "application/pdf" || ext === "pdf") {
    return "pdf";
  }
  if (
    lowerType.includes("word") ||
    lowerType.includes("excel") ||
    lowerType.includes("powerpoint") ||
    lowerType.includes("presentation") ||
    lowerType.includes("spreadsheet") ||
    ["ppt", "pptx", "pps", "ppsx", "odp", "doc", "docx", "xls", "xlsx", "csv"].includes(ext)
  ) {
    return "office";
  }
  if (
    lowerType.startsWith("text/") ||
    lowerType.includes("javascript") ||
    lowerType.includes("json") ||
    lowerType.includes("xml") ||
    lowerType.includes("yaml") ||
    [
      "txt",
      "md",
      "js",
      "ts",
      "tsx",
      "jsx",
      "html",
      "css",
      "json",
      "py",
      "sql",
      "sh",
      "yml",
      "yaml",
      "xml",
      "env",
      "log",
    ].includes(ext)
  ) {
    return "text";
  }
  if (
    lowerType.includes("zip") ||
    lowerType.includes("tar") ||
    lowerType.includes("rar") ||
    lowerType.includes("7z") ||
    lowerType.includes("gz") ||
    ["zip", "rar", "7z", "tar", "gz", "bz2"].includes(ext)
  ) {
    return "archive";
  }
  return "other";
}

/** Zero-lag direct browser-to-cloud upload via XHR (Supabase, UploadThing, Cloudinary) */
export async function uploadToExternalStorage(
  file: File,
  padId: string,
  fileId: string,
  onProgress?: (p: number) => void
): Promise<{
  provider: "supabase" | "uploadthing" | "cloudinary";
  downloadUrl: string;
  storageKey: string;
} | null> {
  try {
    const signRes = await fetch("/api/storage/sign", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        fileName: file.name,
        fileSize: file.size,
        fileType: file.type || "application/octet-stream",
        padId,
        fileId,
      }),
    });
    if (!signRes.ok) return null;
    const sign = await signRes.json();
    if (!sign?.provider || sign.provider === "firestore" || !sign.uploadUrl) {
      return null;
    }

    return await new Promise((resolve, reject) => {
      const xhr = new XMLHttpRequest();
      xhr.open(sign.provider === "supabase" ? "PUT" : "POST", sign.uploadUrl, true);

      xhr.upload.onprogress = (e) => {
        if (e.lengthComputable && onProgress) {
          onProgress(Math.min(96, Math.round((e.loaded / e.total) * 96)));
        }
      };

      xhr.onload = () => {
        if (xhr.status >= 200 && xhr.status < 300) {
          if (sign.provider === "cloudinary") {
            try {
              const resp = JSON.parse(xhr.responseText);
              resolve({
                provider: "cloudinary",
                downloadUrl: resp.secure_url,
                storageKey: resp.public_id,
              });
            } catch {
              reject(new Error("Invalid Cloudinary response"));
            }
          } else {
            resolve({
              provider: sign.provider,
              downloadUrl: sign.publicUrl,
              storageKey: sign.storageKey,
            });
          }
        } else {
          reject(new Error(`${sign.provider} upload failed (${xhr.status})`));
        }
      };

      xhr.onerror = () => reject(new Error(`${sign.provider} network error`));

      if (sign.provider === "supabase") {
        xhr.setRequestHeader("Content-Type", file.type || "application/octet-stream");
        xhr.setRequestHeader("x-upsert", "true");
        xhr.send(file);
      } else {
        const form = new FormData();
        if (sign.fields) {
          for (const [k, v] of Object.entries(sign.fields)) {
            form.append(k, String(v));
          }
        }
        form.append("file", file);
        xhr.send(form);
      }
    });
  } catch (err) {
    console.warn("External storage upload fallback to Firestore:", err);
    return null;
  }
}

/** Generic bounded-concurrency worker pool */
export async function runPool<T, R>(
  items: T[],
  concurrency: number,
  worker: (item: T, index: number) => Promise<R>
): Promise<R[]> {
  const results: R[] = new Array(items.length);
  let cursor = 0;
  const count = Math.min(Math.max(1, concurrency), items.length);
  await Promise.all(
    Array.from({ length: count }, async () => {
      while (cursor < items.length) {
        const idx = cursor++;
        results[idx] = await worker(items[idx], idx);
      }
    })
  );
  return results;
}

/** Assemble a file from inline dataUrl, CDN URL (streamed progress), or Firestore chunks into a Blob + ObjectURL */
export async function assembleFileBlob(
  file: FileMetadata,
  onProgress?: (p: number) => void
): Promise<{ blob: Blob; url: string }> {
  if (!file.chunkCount && file.downloadUrl) {
    const resp = await fetch(file.downloadUrl);
    if (!resp.ok) {
      throw new Error(`Download failed (${resp.status})`);
    }
    const contentLength = Number(resp.headers.get("content-length") || file.fileSize || 0);
    if (resp.body && contentLength > 0 && onProgress) {
      const reader = resp.body.getReader();
      const chunks: Uint8Array[] = [];
      let loaded = 0;
      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        if (value) {
          chunks.push(value);
          loaded += value.byteLength;
          onProgress(Math.min(99, Math.round((loaded / contentLength) * 100)));
        }
      }
      onProgress(100);
      const blob = new Blob(chunks as BlobPart[], {
        type: file.fileType || resp.headers.get("content-type") || "application/octet-stream",
      });
      const url = window.URL.createObjectURL(blob);
      return { blob, url };
    }

    const blob = await resp.blob();
    if (onProgress) onProgress(100);
    const url = window.URL.createObjectURL(blob);
    return { blob, url };
  }

  const chunkCount = file.chunkCount || 1;
  let completedCount = 0;

  // High-speed worker pool (concurrency 10) + automatic 3x retry per chunk
  const indices = Array.from({ length: chunkCount }, (_, i) => i);
  const chunkArrays = await runPool(indices, 10, async (i) => {
    const snap = await withRetry(() =>
      getDoc(doc(db, "files", file.fileId, "chunks", i.toString()))
    );
    const bytes = snap.exists()
      ? base64ToUint8(snap.data().data as string)
      : new Uint8Array(0);
    completedCount++;
    if (onProgress) onProgress(Math.round((completedCount / chunkCount) * 100));
    return bytes;
  });

  const blob = new Blob(chunkArrays as BlobPart[], {
    type: file.fileType || "application/octet-stream",
  });
  const url = window.URL.createObjectURL(blob);
  return { blob, url };
}

/** Client-side PPTX slide text & structure extractor */
export async function parsePptxSlides(blobUrl: string): Promise<PptxSlide[] | null> {
  try {
    const response = await fetch(blobUrl);
    const arrayBuffer = await response.arrayBuffer();
    const zip = await JSZip.loadAsync(arrayBuffer);

    const slideFileNames = Object.keys(zip.files).filter((name) =>
      /^ppt\/slides\/slide[0-9]+\.xml$/.test(name)
    );

    slideFileNames.sort((a, b) => {
      const numA = parseInt(a.replace(/[^0-9]/g, ""), 10) || 0;
      const numB = parseInt(b.replace(/[^0-9]/g, ""), 10) || 0;
      return numA - numB;
    });

    if (slideFileNames.length === 0) return null;

    const parser = new DOMParser();
    const parsedSlides: PptxSlide[] = [];

    for (let i = 0; i < slideFileNames.length; i++) {
      const xmlContent = await zip.files[slideFileNames[i]].async("text");
      const xmlDoc = parser.parseFromString(xmlContent, "text/xml");
      const pNodes = Array.from(xmlDoc.getElementsByTagNameNS("*", "p"));
      const paragraphs: string[] = [];

      pNodes.forEach((p) => {
        const tNodes = Array.from(p.getElementsByTagNameNS("*", "t"));
        const pText = tNodes
          .map((t) => t.textContent || "")
          .join("")
          .trim();
        if (pText && !paragraphs.includes(pText)) {
          paragraphs.push(pText);
        }
      });

      const title = paragraphs.length > 0 ? paragraphs[0] : `Slide ${i + 1}`;
      const content = paragraphs.length > 1 ? paragraphs.slice(1) : [];

      // Extract embedded slide images via slideN.xml.rels
      const images: string[] = [];
      try {
        const slideFileName = slideFileNames[i].split("/").pop();
        const relsPath = `ppt/slides/_rels/${slideFileName}.rels`;
        const relsFile = zip.files[relsPath];
        if (relsFile) {
          const relsXml = await relsFile.async("text");
          const relsDoc = parser.parseFromString(relsXml, "text/xml");
          const relNodes = Array.from(relsDoc.getElementsByTagName("Relationship"));
          for (const rel of relNodes) {
            if (images.length >= 4) break;
            const target = rel.getAttribute("Target") || "";
            if (/\.(png|jpe?g|gif|webp|svg)$/i.test(target)) {
              const normalized = target.startsWith("../")
                ? `ppt/${target.replace(/^(\.\.\/)+/, "")}`
                : target.startsWith("ppt/")
                ? target
                : `ppt/slides/${target}`;
              const mediaFile = zip.files[normalized];
              if (mediaFile) {
                const b64 = await mediaFile.async("base64");
                const ext = normalized.split(".").pop()?.toLowerCase() || "png";
                const mime = ext === "jpg" ? "jpeg" : ext === "svg" ? "svg+xml" : ext;
                images.push(`data:image/${mime};base64,${b64}`);
              }
            }
          }
        }
      } catch {}

      parsedSlides.push({
        slideNumber: i + 1,
        title,
        paragraphs: content,
        images,
      });
    }

    return parsedSlides;
  } catch (err) {
    console.warn("PPTX slide extraction fallback", err);
    return null;
  }
}

/** Client-side DOCX paragraph extractor */
export async function parseDocxParagraphs(blobUrl: string): Promise<string[] | null> {
  try {
    const response = await fetch(blobUrl);
    const arrayBuffer = await response.arrayBuffer();
    const zip = await JSZip.loadAsync(arrayBuffer);
    const docXml = zip.files["word/document.xml"];
    if (!docXml) return null;

    const xmlText = await docXml.async("text");
    const parser = new DOMParser();
    const xmlDoc = parser.parseFromString(xmlText, "text/xml");
    const pNodes = Array.from(xmlDoc.getElementsByTagNameNS("*", "p"));
    const paragraphs: string[] = [];

    pNodes.forEach((p) => {
      const tNodes = Array.from(p.getElementsByTagNameNS("*", "t"));
      const text = tNodes.map((t) => t.textContent || "").join("").trim();
      if (text) paragraphs.push(text);
    });

    return paragraphs.length > 0 ? paragraphs : null;
  } catch (err) {
    console.warn("DOCX extraction fallback", err);
    return null;
  }
}

/** Client-side CSV parser (handles quoted fields) */
export async function parseCsvTable(blobUrl: string): Promise<string[][] | null> {
  try {
    const response = await fetch(blobUrl);
    const text = await response.text();
    const rows: string[][] = [];
    let currentRow: string[] = [];
    let currentCell = "";
    let inQuotes = false;

    for (let i = 0; i < text.length; i++) {
      const ch = text[i];
      const next = text[i + 1];
      if (inQuotes) {
        if (ch === '"' && next === '"') {
          currentCell += '"';
          i++;
        } else if (ch === '"') {
          inQuotes = false;
        } else {
          currentCell += ch;
        }
      } else {
        if (ch === '"') {
          inQuotes = true;
        } else if (ch === ",") {
          currentRow.push(currentCell.trim());
          currentCell = "";
        } else if (ch === "\r" && next === "\n") {
          currentRow.push(currentCell.trim());
          if (currentRow.some((c) => c !== "")) rows.push(currentRow);
          currentRow = [];
          currentCell = "";
          i++;
        } else if (ch === "\n" || ch === "\r") {
          currentRow.push(currentCell.trim());
          if (currentRow.some((c) => c !== "")) rows.push(currentRow);
          currentRow = [];
          currentCell = "";
        } else {
          currentCell += ch;
        }
      }
    }
    currentRow.push(currentCell.trim());
    if (currentRow.some((c) => c !== "")) rows.push(currentRow);

    return rows.length > 0 ? rows.slice(0, 500) : null;
  } catch (err) {
    console.warn("CSV parse fallback", err);
    return null;
  }
}

function colRefToIndex(ref: string): number {
  const letters = ref.replace(/[0-9]/g, "").toUpperCase();
  let col = 0;
  for (let i = 0; i < letters.length; i++) {
    col = col * 26 + (letters.charCodeAt(i) - 64);
  }
  return Math.max(0, col - 1);
}

/** Client-side XLSX first-sheet table extractor */
export async function parseXlsxTable(blobUrl: string): Promise<string[][] | null> {
  try {
    const response = await fetch(blobUrl);
    const arrayBuffer = await response.arrayBuffer();
    const zip = await JSZip.loadAsync(arrayBuffer);
    const parser = new DOMParser();

    // Load shared strings if present
    const sharedStrings: string[] = [];
    const ssFile = zip.files["xl/sharedStrings.xml"];
    if (ssFile) {
      const ssXml = await ssFile.async("text");
      const ssDoc = parser.parseFromString(ssXml, "text/xml");
      const siNodes = Array.from(ssDoc.getElementsByTagNameNS("*", "si"));
      siNodes.forEach((si) => {
        const tNodes = Array.from(si.getElementsByTagNameNS("*", "t"));
        sharedStrings.push(tNodes.map((t) => t.textContent || "").join(""));
      });
    }

    const sheetNames = Object.keys(zip.files)
      .filter((name) => /^xl\/worksheets\/sheet[0-9]+\.xml$/.test(name))
      .sort((a, b) => {
        const numA = parseInt(a.replace(/[^0-9]/g, ""), 10) || 0;
        const numB = parseInt(b.replace(/[^0-9]/g, ""), 10) || 0;
        return numA - numB;
      });

    if (sheetNames.length === 0) return null;

    const sheetXml = await zip.files[sheetNames[0]].async("text");
    const sheetDoc = parser.parseFromString(sheetXml, "text/xml");
    const rowNodes = Array.from(sheetDoc.getElementsByTagNameNS("*", "row")).slice(0, 500);
    const table: string[][] = [];
    let maxCols = 0;

    rowNodes.forEach((rowNode) => {
      const rowArr: string[] = [];
      const cells = Array.from(rowNode.getElementsByTagNameNS("*", "c"));
      cells.forEach((cell) => {
        const ref = cell.getAttribute("r") || "";
        const colIdx = ref ? colRefToIndex(ref) : rowArr.length;
        const type = cell.getAttribute("t") || "";
        let val = "";
        if (type === "inlineStr") {
          const t = cell.getElementsByTagNameNS("*", "t")[0];
          val = t?.textContent || "";
        } else {
          const v = cell.getElementsByTagNameNS("*", "v")[0];
          const raw = v?.textContent || "";
          val = type === "s" ? sharedStrings[parseInt(raw, 10)] || "" : raw;
        }
        while (rowArr.length <= colIdx) rowArr.push("");
        rowArr[colIdx] = val;
        if (rowArr.length > maxCols) maxCols = rowArr.length;
      });
      if (rowArr.some((c) => c !== "")) table.push(rowArr);
    });

    table.forEach((r) => {
      while (r.length < maxCols) r.push("");
    });

    return table.length > 0 ? table : null;
  } catch (err) {
    console.warn("XLSX extraction fallback", err);
    return null;
  }
}

/** SHA-256 hash helper for share link passcodes */
export async function hashPasscode(passcode: string): Promise<string> {
  const data = new TextEncoder().encode(passcode.trim());
  const hashBuffer = await crypto.subtle.digest("SHA-256", data);
  const hashArray = Array.from(new Uint8Array(hashBuffer));
  return hashArray.map((b) => b.toString(16).padStart(2, "0")).join("");
}

/** Trigger native browser download from a Blob or URL */
export function triggerBrowserDownload(url: string, fileName: string) {
  const a = document.createElement("a");
  a.style.display = "none";
  a.href = url;
  a.download = fileName;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
}

/** Compute SHA-256 hex checksum of a Blob/File (capped at 500MB to prevent browser OOM) */
export async function computeSha256Hex(blob: Blob): Promise<string | null> {
  try {
    if (blob.size > 500 * 1024 * 1024 || typeof crypto === "undefined" || !crypto.subtle) {
      return null;
    }
    const buffer = await blob.arrayBuffer();
    const digest = await crypto.subtle.digest("SHA-256", buffer);
    return Array.from(new Uint8Array(digest))
      .map((b) => b.toString(16).padStart(2, "0"))
      .join("");
  } catch {
    return null;
  }
}

/** Inspect RTCPeerConnection stats to determine connection type (LAN / P2P / TURN) & RTT latency */
export async function getWebRtcDiagnostics(
  pc: RTCPeerConnection
): Promise<{ connectionType: string; rttMs: number | null }> {
  try {
    const stats = await pc.getStats();
    let activePair: any = null;
    const candidates = new Map<string, any>();

    stats.forEach((report) => {
      if (report.type === "remote-candidate" || report.type === "local-candidate") {
        candidates.set(report.id, report);
      }
      if (report.type === "candidate-pair" && (report.nominated || report.state === "succeeded")) {
        activePair = report;
      }
    });

    if (!activePair) return { connectionType: "P2P", rttMs: null };
    const rttMs =
      typeof activePair.currentRoundTripTime === "number"
        ? Math.round(activePair.currentRoundTripTime * 1000)
        : null;

    const remote = candidates.get(activePair.remoteCandidateId);
    const local = candidates.get(activePair.localCandidateId);
    const candType = remote?.candidateType || local?.candidateType || "";

    let connectionType = "Direct P2P";
    if (candType === "relay") connectionType = "TURN Relay";
    else if (candType === "host") connectionType = "Direct LAN";
    else if (candType === "srflx" || candType === "prflx") connectionType = "Direct P2P";

    return { connectionType, rttMs };
  } catch {
    return { connectionType: "P2P", rttMs: null };
  }
}

/** Recursively collect files + relative folder paths from a DataTransfer drop */
export async function collectDroppedEntries(
  dataTransfer: DataTransfer
): Promise<{ file: File; relativePath: string }[]> {
  const items = dataTransfer.items ? Array.from(dataTransfer.items) : [];
  const entries = items
    .map((item) => (typeof item.webkitGetAsEntry === "function" ? item.webkitGetAsEntry() : null))
    .filter(Boolean) as FileSystemEntry[];

  if (entries.length === 0) {
    return Array.from(dataTransfer.files || []).map((file) => ({
      file,
      relativePath: (file as any).webkitRelativePath || file.name,
    }));
  }

  const results: { file: File; relativePath: string }[] = [];

  const readEntry = async (entry: FileSystemEntry, prefix: string): Promise<void> => {
    if (entry.isFile) {
      const fileEntry = entry as FileSystemFileEntry;
      const file = await new Promise<File>((resolve, reject) => fileEntry.file(resolve, reject));
      results.push({ file, relativePath: prefix ? `${prefix}/${file.name}` : file.name });
    } else if (entry.isDirectory) {
      const dirEntry = entry as FileSystemDirectoryEntry;
      const reader = dirEntry.createReader();
      const nextPrefix = prefix ? `${prefix}/${entry.name}` : entry.name;
      const readAll = async (): Promise<FileSystemEntry[]> => {
        const batch = await new Promise<FileSystemEntry[]>((resolve, reject) =>
          reader.readEntries(resolve, reject)
        );
        if (batch.length === 0) return [];
        return batch.concat(await readAll());
      };
      const children = await readAll();
      for (const child of children) {
        await readEntry(child, nextPrefix);
      }
    }
  };

  for (const entry of entries) {
    await readEntry(entry, "");
  }
  return results;
}

/** Package 1+ files or folder trees into a single File (instant STORE ZIP if multiple or nested) */
export async function packageDropBatch(
  entries: { file: File; relativePath: string }[]
): Promise<File> {
  if (entries.length === 1 && !entries[0].relativePath.includes("/")) {
    return entries[0].file;
  }
  const zip = new JSZip();
  for (const { file, relativePath } of entries) {
    zip.file(relativePath || file.name, file);
  }
  const blob = await zip.generateAsync({ type: "blob", compression: "STORE" });
  const rootFolder = entries[0]?.relativePath.includes("/")
    ? entries[0].relativePath.split("/")[0]
    : null;
  const zipName = rootFolder
    ? `${rootFolder}.zip`
    : `padx-drop-${entries.length}-files.zip`;
  return new File([blob], zipName, { type: "application/zip" });
}
