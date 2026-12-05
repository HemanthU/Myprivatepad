import { doc, getDoc } from "firebase/firestore";
import { db } from "@/lib/firebase";
import JSZip from "jszip";

export const CHUNK_SIZE = 700 * 1024;
export const MAX_FILE_SIZE = 20 * 1024 * 1024;

export type FileMetadata = {
  fileId: string;
  padId: string;
  fileName: string;
  fileType: string;
  fileSize: number;
  uploadedAt: string;
  storagePath: string;
  downloadUrl: string;
  isEncrypted: boolean;
  isBurnAfterRead: boolean;
  totalViews: number;
  totalDownloads: number;
  isFavorite?: boolean;
  tags?: string[];
  chunkCount?: number;
};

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

/** Assemble a file from inline dataUrl or Firestore chunks into a Blob + ObjectURL */
export async function assembleFileBlob(
  file: FileMetadata,
  onProgress?: (p: number) => void
): Promise<{ blob: Blob; url: string }> {
  if (!file.chunkCount && file.downloadUrl) {
    if (onProgress) onProgress(100);
    const resp = await fetch(file.downloadUrl);
    const blob = await resp.blob();
    const url = window.URL.createObjectURL(blob);
    return { blob, url };
  }

  const chunkCount = file.chunkCount || 1;
  let completedCount = 0;

  const chunkPromises = Array.from({ length: chunkCount }, (_, i) =>
    getDoc(doc(db, "files", file.fileId, "chunks", i.toString())).then((snap) => {
      completedCount++;
      if (onProgress) onProgress(Math.round((completedCount / chunkCount) * 100));
      if (snap.exists()) {
        return base64ToUint8(snap.data().data as string);
      }
      return new Uint8Array(0);
    })
  );

  const chunkArrays = await Promise.all(chunkPromises);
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

      parsedSlides.push({
        slideNumber: i + 1,
        title,
        paragraphs: content,
      });
    }

    return parsedSlides;
  } catch (err) {
    console.warn("PPTX slide extraction fallback", err);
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
