"use client";

import { useEffect, useState, useRef, useCallback } from "react";
import { useParams, useRouter } from "next/navigation";
import { doc, getDoc, setDoc, deleteDoc } from "firebase/firestore";
import { db } from "@/lib/firebase";
import ThemeToggle from "@/components/ThemeToggle";
import JSZip from "jszip";
import {
  FileMetadata,
  SharedFileLink,
  PptxSlide,
  assembleFileBlob,
  formatSize,
  getFileCategory,
  hashPasscode,
  parsePptxSlides,
  parseDocxParagraphs,
  parseCsvTable,
  parseXlsxTable,
  triggerBrowserDownload,
} from "@/lib/fileUtils";
import {
  Lock,
  Download,
  Loader2,
  Music,
  FileText,
  ChevronLeft,
  ChevronRight,
  Copy,
  Check,
  Flame,
  Clock,
  Eye,
  Share2,
  FolderArchive,
  AlertTriangle,
  Archive,
  Code,
  Image as ImageIcon,
  Video,
  File as FileIcon,
} from "lucide-react";
import { formatDistanceToNow } from "date-fns";

export default function SharedFilePage() {
  const params = useParams();
  const router = useRouter();
  const id = params.id as string;

  const [linkData, setLinkData] = useState<SharedFileLink | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [needsPasscode, setNeedsPasscode] = useState(false);
  const [passcodeInput, setPasscodeInput] = useState("");
  const [passcodeError, setPasscodeError] = useState<string | null>(null);
  const [verifyingPasscode, setVerifyingPasscode] = useState(false);

  const [bundleFiles, setBundleFiles] = useState<FileMetadata[]>([]);
  const [activeFile, setActiveFile] = useState<FileMetadata | null>(null);
  const [blobUrl, setBlobUrl] = useState<string | null>(null);
  const [loadProgress, setLoadProgress] = useState(0);
  const [textContent, setTextContent] = useState<string | null>(null);
  const [pptxSlides, setPptxSlides] = useState<PptxSlide[] | null>(null);
  const [docxParagraphs, setDocxParagraphs] = useState<string[] | null>(null);
  const [tableRows, setTableRows] = useState<string[][] | null>(null);
  const [currentSlideIndex, setCurrentSlideIndex] = useState(0);
  const [copiedText, setCopiedText] = useState(false);
  const [zipLoading, setZipLoading] = useState(false);
  const [canNativeShare, setCanNativeShare] = useState(false);

  const blobCache = useRef<Map<string, { blob: Blob; url: string }>>(new Map());
  const hasCountedView = useRef(false);

  useEffect(() => {
    setCanNativeShare(typeof navigator !== "undefined" && typeof navigator.share === "function");
    const cache = blobCache.current;
    return () => {
      cache.forEach(({ url }) => {
        if (url.startsWith("blob:")) window.URL.revokeObjectURL(url);
      });
      cache.clear();
    };
  }, []);

  // Keyboard navigation for PPTX slides
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (pptxSlides && pptxSlides.length > 0) {
        if (e.key === "ArrowRight") {
          setCurrentSlideIndex((prev) => Math.min(pptxSlides.length - 1, prev + 1));
        } else if (e.key === "ArrowLeft") {
          setCurrentSlideIndex((prev) => Math.max(0, prev - 1));
        }
      }
    };
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [pptxSlides]);

  const loadFilePreview = useCallback(async (file: FileMetadata) => {
    setActiveFile(file);
    setBlobUrl(null);
    setTextContent(null);
    setPptxSlides(null);
    setDocxParagraphs(null);
    setTableRows(null);
    setCurrentSlideIndex(0);
    setLoadProgress(0);

    try {
      let result = blobCache.current.get(file.fileId);
      if (!result) {
        result = await assembleFileBlob(file, (p) => setLoadProgress(p));
        blobCache.current.set(file.fileId, result);
      } else {
        setLoadProgress(100);
      }

      setBlobUrl(result.url);

      const category = getFileCategory(file.fileType, file.fileName);
      if (category === "text") {
        const txt = await result.blob.text();
        setTextContent(txt);
      }

      const lowerName = file.fileName.toLowerCase();
      if (lowerName.endsWith(".pptx")) {
        const slides = await parsePptxSlides(result.url);
        setPptxSlides(slides);
      } else if (lowerName.endsWith(".docx")) {
        const paragraphs = await parseDocxParagraphs(result.url);
        setDocxParagraphs(paragraphs);
      } else if (lowerName.endsWith(".xlsx")) {
        const rows = await parseXlsxTable(result.url);
        setTableRows(rows);
      } else if (lowerName.endsWith(".csv")) {
        const rows = await parseCsvTable(result.url);
        setTableRows(rows);
      }
    } catch (err: any) {
      setError("Failed to load file: " + (err?.message || "Unknown error"));
    }
  }, []);

  const unlockAndLoadFiles = useCallback(
    async (data: SharedFileLink) => {
      const linkRef = doc(db, "oneTimeFileLinks", id);
      const targetIds =
        data.fileIds && data.fileIds.length > 0
          ? data.fileIds
          : data.fileId
          ? [data.fileId]
          : [];

      if (targetIds.length === 0) {
        setError("No files are associated with this link.");
        return;
      }

      const fileDocs = await Promise.all(
        targetIds.map((fid) => getDoc(doc(db, "files", fid)))
      );

      const validFiles: FileMetadata[] = [];
      for (const snap of fileDocs) {
        if (snap.exists()) {
          validFiles.push(snap.data() as FileMetadata);
        }
      }

      if (validFiles.length === 0) {
        setError("The shared file(s) have been deleted or are no longer available.");
        await setDoc(linkRef, { ...data, used: true }, { merge: true });
        return;
      }

      // Increment view count once per page load
      if (!hasCountedView.current) {
        hasCountedView.current = true;
        const currentViews = data.views ?? (data.used ? 1 : 0);
        const nextViews = currentViews + 1;
        const effectiveMax = data.maxViews !== undefined ? data.maxViews : 1;
        const updatedLink: SharedFileLink = {
          ...data,
          views: nextViews,
          used: effectiveMax !== null && nextViews >= effectiveMax ? true : data.used || false,
        };
        setLinkData(updatedLink);
        await setDoc(linkRef, updatedLink, { merge: true });
      }

      setBundleFiles(validFiles);
      await loadFilePreview(validFiles[0]);

      // Burn-after-read cleanup if applicable
      for (const f of validFiles) {
        if (f.isBurnAfterRead) {
          if (f.chunkCount) {
            await Promise.all(
              Array.from({ length: f.chunkCount }, (_, i) =>
                deleteDoc(doc(db, "files", f.fileId, "chunks", i.toString()))
              )
            );
          }
          await deleteDoc(doc(db, "files", f.fileId));
        }
      }
    },
    [id, loadFilePreview]
  );

  useEffect(() => {
    const fetchLink = async () => {
      try {
        const linkRef = doc(db, "oneTimeFileLinks", id);
        const linkSnap = await getDoc(linkRef);

        if (!linkSnap.exists()) {
          setError("This shared link does not exist.");
          return;
        }

        const data = { id: linkSnap.id, ...(linkSnap.data() as Omit<SharedFileLink, "id">) };

        if (data.revoked) {
          setError("This shared link was revoked by the owner.");
          return;
        }

        if (data.expiresAt && new Date(data.expiresAt).getTime() < Date.now()) {
          setError("This shared link has expired.");
          return;
        }

        const effectiveMax = data.maxViews !== undefined ? data.maxViews : 1;
        const currentViews = data.views ?? (data.used ? 1 : 0);

        if (effectiveMax !== null && currentViews >= effectiveMax) {
          const createdTime = new Date(data.createdAt).getTime();
          // Allow 10s grace for immediate double-render on legacy 1-time links
          if (!(effectiveMax === 1 && Date.now() - createdTime <= 10000 && !hasCountedView.current)) {
            setError("This shared link has reached its view limit and is now expired.");
            return;
          }
        }

        setLinkData(data);

        if (data.passcodeHash) {
          setNeedsPasscode(true);
          return;
        }

        await unlockAndLoadFiles(data);
      } catch (err: any) {
        setError("Failed to open shared link: " + (err?.message || "Unknown error"));
      }
    };

    fetchLink();
  }, [id, unlockAndLoadFiles]);

  const handlePasscodeSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!linkData || !passcodeInput.trim()) return;
    setVerifyingPasscode(true);
    setPasscodeError(null);
    try {
      const hashed = await hashPasscode(passcodeInput);
      if (hashed !== linkData.passcodeHash) {
        setPasscodeError("Incorrect passcode. Please try again.");
        setVerifyingPasscode(false);
        return;
      }
      setNeedsPasscode(false);
      await unlockAndLoadFiles(linkData);
    } catch {
      setPasscodeError("Verification failed.");
    } finally {
      setVerifyingPasscode(false);
    }
  };

  const handleDownloadActive = async () => {
    if (!activeFile) return;
    let entry = blobCache.current.get(activeFile.fileId);
    if (!entry) {
      entry = await assembleFileBlob(activeFile);
      blobCache.current.set(activeFile.fileId, entry);
    }
    triggerBrowserDownload(entry.url, activeFile.fileName);
  };

  const handleDownloadAllZip = async () => {
    if (bundleFiles.length === 0) return;
    setZipLoading(true);
    try {
      const zip = new JSZip();
      for (const f of bundleFiles) {
        let entry = blobCache.current.get(f.fileId);
        if (!entry) {
          entry = await assembleFileBlob(f);
          blobCache.current.set(f.fileId, entry);
        }
        zip.file(f.fileName, entry.blob);
      }
      const zipBlob = await zip.generateAsync({ type: "blob" });
      const zipUrl = window.URL.createObjectURL(zipBlob);
      triggerBrowserDownload(zipUrl, `padx-bundle-${id}.zip`);
      setTimeout(() => window.URL.revokeObjectURL(zipUrl), 10000);
    } finally {
      setZipLoading(false);
    }
  };

  const handleNativeShare = async () => {
    if (!navigator.share) return;
    try {
      if (activeFile && blobCache.current.has(activeFile.fileId)) {
        const entry = blobCache.current.get(activeFile.fileId)!;
        const fileObj = new File([entry.blob], activeFile.fileName, {
          type: activeFile.fileType || "application/octet-stream",
        });
        if (navigator.canShare?.({ files: [fileObj] })) {
          await navigator.share({
            title: activeFile.fileName,
            text: `Shared via PadX`,
            files: [fileObj],
          });
          return;
        }
      }
      await navigator.share({
        title: activeFile?.fileName || "Shared File on PadX",
        text: "Open this secure file link on PadX",
        url: window.location.href,
      });
    } catch {
      // User cancelled share sheet
    }
  };

  const getSmallIcon = (file: FileMetadata) => {
    const cat = getFileCategory(file.fileType, file.fileName);
    if (cat === "image") return <ImageIcon size={16} className="text-white/90" />;
    if (cat === "audio") return <Music size={16} className="text-white/90" />;
    if (cat === "video") return <Video size={16} className="text-white/90" />;
    if (cat === "pdf" || cat === "office") return <FileText size={16} className="text-white/90" />;
    if (cat === "text") return <Code size={16} className="text-white/90" />;
    if (cat === "archive") return <Archive size={16} className="text-white/90" />;
    return <FileIcon size={16} className="text-white/70" />;
  };

  if (error) {
    return (
      <div className="min-h-screen bg-background text-foreground flex flex-col items-center justify-center font-sans p-6 text-center">
        <div className="absolute top-4 right-4">
          <ThemeToggle />
        </div>
        <div className="max-w-md w-full glass-frosted border border-white/15 rounded-3xl p-8 shadow-2xl flex flex-col items-center">
          <div className="w-16 h-16 rounded-2xl bg-red-500/10 border border-red-500/20 flex items-center justify-center mb-5">
            <AlertTriangle size={32} className="text-red-400" />
          </div>
          <h1 className="text-2xl font-extrabold mb-2 text-foreground">Link Unavailable</h1>
          <p className="text-sm text-gray-400 mb-6 leading-relaxed">{error}</p>
          <button
            onClick={() => router.push("/")}
            className="px-6 py-2.5 rounded-xl bg-black text-white dark:bg-white dark:text-black font-bold text-xs hover:opacity-90 transition-all"
          >
            Return Home
          </button>
        </div>
      </div>
    );
  }

  if (needsPasscode) {
    return (
      <div className="min-h-screen bg-background text-foreground flex flex-col items-center justify-center font-sans p-6">
        <div className="absolute top-4 right-4">
          <ThemeToggle />
        </div>
        <form
          onSubmit={handlePasscodeSubmit}
          className="max-w-sm w-full glass-frosted border border-white/15 rounded-3xl p-8 shadow-2xl flex flex-col items-center text-center"
        >
          <div className="w-16 h-16 rounded-2xl glass-clear border border-white/15 flex items-center justify-center mb-5">
            <Lock size={28} className="text-foreground" />
          </div>
          <h1 className="text-xl font-extrabold mb-1">Protected File</h1>
          <p className="text-xs text-gray-400 mb-5">
            Enter the passcode to unlock {linkData?.fileName || "this shared file"}.
          </p>
          <input
            type="password"
            value={passcodeInput}
            onChange={(e) => setPasscodeInput(e.target.value)}
            placeholder="Enter passcode..."
            autoFocus
            className="w-full px-4 py-2.5 rounded-xl glass-clear border border-white/15 focus:border-white/40 outline-none text-sm mb-3 text-center tracking-widest"
          />
          {passcodeError && (
            <p className="text-xs text-red-400 mb-3 font-medium">{passcodeError}</p>
          )}
          <button
            type="submit"
            disabled={verifyingPasscode || !passcodeInput.trim()}
            className="w-full py-2.5 rounded-xl bg-black text-white dark:bg-white dark:text-black font-bold text-xs hover:opacity-90 transition-all disabled:opacity-50 flex items-center justify-center gap-2"
          >
            {verifyingPasscode ? <Loader2 size={14} className="animate-spin" /> : <Lock size={14} />}
            Unlock File
          </button>
        </form>
      </div>
    );
  }

  if (!activeFile) {
    return (
      <div className="min-h-screen bg-background text-foreground flex flex-col items-center justify-center font-sans gap-3">
        <Loader2 size={32} className="animate-spin text-foreground/70" />
        <p className="text-xs font-mono text-gray-400">Verifying secure link...</p>
      </div>
    );
  }

  const category = getFileCategory(activeFile.fileType, activeFile.fileName);
  const effectiveMax = linkData?.maxViews !== undefined ? linkData.maxViews : 1;
  const usedViews = linkData?.views ?? 1;
  const remainingViews = effectiveMax !== null ? Math.max(0, effectiveMax - usedViews) : null;

  return (
    <div className="min-h-screen bg-background text-foreground flex flex-col font-sans">
      {/* Header */}
      <header className="w-full flex flex-wrap items-center justify-between gap-3 px-4 sm:px-6 py-3.5 border-b border-white/10 glass-frosted sticky top-0 z-20">
        <div className="flex items-center gap-3 min-w-0">
          <div className="p-2 glass-clear rounded-xl border border-white/10 shrink-0">
            {bundleFiles.length > 1 ? <FolderArchive size={18} /> : getSmallIcon(activeFile)}
          </div>
          <div className="min-w-0">
            <h1 className="text-sm sm:text-base font-bold truncate">{activeFile.fileName}</h1>
            <div className="flex flex-wrap items-center gap-2 text-[11px] font-mono text-gray-400">
              <span>{formatSize(activeFile.fileSize)}</span>
              {remainingViews !== null && (
                <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded-md glass-clear border border-white/10 text-foreground/80">
                  {remainingViews === 0 ? (
                    <>
                      <Flame size={10} className="text-orange-400" /> Last view
                    </>
                  ) : (
                    <>
                      <Eye size={10} /> {remainingViews} view{remainingViews === 1 ? "" : "s"} left
                    </>
                  )}
                </span>
              )}
              {linkData?.expiresAt && (
                <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded-md glass-clear border border-white/10 text-foreground/80">
                  <Clock size={10} /> Expires in {formatDistanceToNow(new Date(linkData.expiresAt))}
                </span>
              )}
            </div>
          </div>
        </div>

        <div className="flex items-center gap-2">
          {canNativeShare && (
            <button
              onClick={handleNativeShare}
              className="px-3 py-1.5 glass-clear hover:glass-frosted border border-white/15 rounded-xl text-xs font-semibold flex items-center gap-1.5 transition-all"
            >
              <Share2 size={13} /> <span className="hidden sm:inline">Share via App</span>
            </button>
          )}
          {bundleFiles.length > 1 && (
            <button
              onClick={handleDownloadAllZip}
              disabled={zipLoading}
              className="px-3 py-1.5 glass-clear hover:glass-frosted border border-white/15 rounded-xl text-xs font-semibold flex items-center gap-1.5 transition-all disabled:opacity-50"
            >
              {zipLoading ? <Loader2 size={13} className="animate-spin" /> : <Archive size={13} />}
              <span>Download All ({bundleFiles.length})</span>
            </button>
          )}
          <button
            onClick={handleDownloadActive}
            className="px-4 py-1.5 bg-black text-white dark:bg-white dark:text-black font-bold rounded-xl text-xs flex items-center gap-1.5 hover:opacity-90 transition-all shadow-md"
          >
            <Download size={13} /> Download
          </button>
          <ThemeToggle />
        </div>
      </header>

      {/* Main Content */}
      <div className="flex-1 flex flex-col lg:flex-row overflow-hidden">
        {/* Bundle File Switcher (if multiple files) */}
        {bundleFiles.length > 1 && (
          <aside className="w-full lg:w-72 border-b lg:border-b-0 lg:border-r border-white/10 glass-clear p-3 flex lg:flex-col gap-1.5 overflow-x-auto lg:overflow-y-auto shrink-0">
            <p className="text-[10px] font-bold uppercase tracking-wider text-gray-400 px-2 py-1 hidden lg:block">
              Bundle Files ({bundleFiles.length})
            </p>
            {bundleFiles.map((f) => {
              const isSelected = f.fileId === activeFile.fileId;
              return (
                <button
                  key={f.fileId}
                  onClick={() => loadFilePreview(f)}
                  className={`flex items-center gap-2.5 px-3 py-2 rounded-xl text-left transition-all shrink-0 lg:shrink border ${
                    isSelected
                      ? "glass-frosted border-white/30 text-foreground shadow-sm"
                      : "border-transparent hover:bg-white/5 text-gray-400"
                  }`}
                >
                  {getSmallIcon(f)}
                  <div className="min-w-0 flex-1">
                    <p className="text-xs font-semibold truncate max-w-[160px] lg:max-w-full">
                      {f.fileName}
                    </p>
                    <p className="text-[10px] font-mono opacity-60">{formatSize(f.fileSize)}</p>
                  </div>
                </button>
              );
            })}
          </aside>
        )}

        {/* Preview Canvas */}
        <main className="flex-1 flex items-center justify-center p-4 sm:p-6 bg-black/40 relative overflow-auto min-h-[70vh]">
          {activeFile.isEncrypted ? (
            <div className="text-center p-8 max-w-md glass-frosted rounded-3xl border border-white/15">
              <Lock size={48} className="mx-auto mb-4 text-white" />
              <h2 className="text-lg font-bold mb-2 text-white">Vault Encrypted File</h2>
              <p className="text-gray-400 text-xs mb-5">
                This file was encrypted in Vault Mode. Download it and decrypt with the pad password.
              </p>
              <button
                onClick={handleDownloadActive}
                className="px-6 py-2.5 bg-white text-black font-bold text-xs rounded-xl hover:bg-gray-200 transition-all"
              >
                Download Encrypted File
              </button>
            </div>
          ) : !blobUrl ? (
            <div className="flex flex-col items-center justify-center gap-4 p-8 w-full max-w-md">
              <div className="w-16 h-16 rounded-2xl glass-frosted border border-white/20 flex items-center justify-center">
                <Loader2 size={28} className="text-white animate-spin" />
              </div>
              <div className="text-center w-full">
                <p className="font-bold text-sm text-white mb-1">Assembling Secure File...</p>
                <p className="text-xs font-mono text-gray-400 mb-3">
                  {activeFile.fileName} ({formatSize(activeFile.fileSize)})
                </p>
                <div className="w-full bg-white/10 rounded-full h-2 overflow-hidden border border-white/15 mb-1.5">
                  <div
                    className="bg-white h-full transition-all duration-150 rounded-full"
                    style={{ width: `${Math.max(10, loadProgress)}%` }}
                  />
                </div>
                <p className="text-[11px] font-mono text-gray-400">
                  {loadProgress > 0 ? `${loadProgress}% loaded` : "Connecting..."}
                </p>
              </div>
            </div>
          ) : category === "image" ? (
            <img
              src={blobUrl}
              alt={activeFile.fileName}
              className="max-w-full max-h-[82vh] object-contain rounded-xl shadow-2xl"
            />
          ) : category === "audio" ? (
            <div className="flex flex-col items-center gap-5 p-8 w-full max-w-md glass-frosted rounded-3xl border border-white/15">
              <div className="w-24 h-24 rounded-3xl glass-clear border border-white/15 flex items-center justify-center">
                <Music size={40} className="text-white" />
              </div>
              <div className="text-center">
                <p className="font-bold text-base text-white">{activeFile.fileName}</p>
                <p className="text-xs font-mono text-gray-400 mt-1">
                  {formatSize(activeFile.fileSize)}
                </p>
              </div>
              <audio controls autoPlay src={blobUrl} className="w-full" style={{ colorScheme: "dark" }} />
            </div>
          ) : category === "video" ? (
            <video
              controls
              autoPlay
              src={blobUrl}
              className="max-w-full max-h-[82vh] rounded-xl shadow-2xl"
            />
          ) : category === "pdf" ? (
            <iframe
              src={`${blobUrl}#view=FitH`}
              className="w-full h-[82vh] border-none bg-white rounded-xl shadow-2xl"
            />
          ) : category === "office" && pptxSlides && pptxSlides.length > 0 ? (
            <div className="w-full max-w-4xl flex flex-col h-[78vh]">
              <div className="flex items-center justify-between pb-3 border-b border-white/10">
                <span className="px-3 py-1 rounded-full glass-clear text-xs font-mono text-white border border-white/15">
                  Slide {currentSlideIndex + 1} of {pptxSlides.length}
                </span>
                <div className="flex items-center gap-2">
                  <button
                    onClick={() => setCurrentSlideIndex((p) => Math.max(0, p - 1))}
                    disabled={currentSlideIndex === 0}
                    className="p-2 rounded-xl glass-clear text-white border border-white/15 disabled:opacity-30"
                  >
                    <ChevronLeft size={16} />
                  </button>
                  <button
                    onClick={() => setCurrentSlideIndex((p) => Math.min(pptxSlides.length - 1, p + 1))}
                    disabled={currentSlideIndex === pptxSlides.length - 1}
                    className="p-2 rounded-xl glass-clear text-white border border-white/15 disabled:opacity-30"
                  >
                    <ChevronRight size={16} />
                  </button>
                </div>
              </div>
              <div className="flex-1 my-4 flex items-center justify-center overflow-hidden">
                <div className="w-full max-h-full aspect-[16/9] rounded-2xl bg-white text-slate-900 border border-slate-200 shadow-2xl p-6 sm:p-10 overflow-y-auto flex flex-col">
                  <div className="flex items-center justify-between mb-4 pb-3 border-b border-slate-200 shrink-0">
                    <h2 className="text-lg sm:text-2xl font-extrabold text-slate-900">
                      {pptxSlides[currentSlideIndex].title}
                    </h2>
                    <span className="text-xs font-mono text-slate-400 font-bold">
                      {pptxSlides[currentSlideIndex].slideNumber} / {pptxSlides.length}
                    </span>
                  </div>
                  <div className={`flex-1 grid gap-5 ${pptxSlides[currentSlideIndex].images && pptxSlides[currentSlideIndex].images!.length > 0 ? "grid-cols-1 md:grid-cols-2 items-start" : "grid-cols-1"}`}>
                    <div className="space-y-3">
                      {pptxSlides[currentSlideIndex].paragraphs.map((p, idx) => (
                        <div key={idx} className="flex items-start gap-2.5 text-xs sm:text-sm text-slate-700">
                          <span className="w-1.5 h-1.5 rounded-full bg-slate-900 mt-2 shrink-0" />
                          <span>{p}</span>
                        </div>
                      ))}
                    </div>
                    {pptxSlides[currentSlideIndex].images && pptxSlides[currentSlideIndex].images!.length > 0 && (
                      <div className="grid grid-cols-1 gap-3">
                        {pptxSlides[currentSlideIndex].images!.map((imgSrc, imgIdx) => (
                          <img
                            key={imgIdx}
                            src={imgSrc}
                            alt={`Slide ${currentSlideIndex + 1} visual ${imgIdx + 1}`}
                            className="w-full max-h-52 object-contain rounded-xl border border-slate-200 bg-slate-50"
                          />
                        ))}
                      </div>
                    )}
                  </div>
                </div>
              </div>
            </div>
          ) : category === "office" && docxParagraphs && docxParagraphs.length > 0 ? (
            <div className="w-full max-w-3xl max-h-[80vh] overflow-auto glass-frosted border border-white/15 rounded-3xl p-6 sm:p-10 space-y-3.5">
              {docxParagraphs.map((p, idx) => (
                <p key={idx} className={`${idx === 0 ? "text-xl font-bold text-white pb-2 border-b border-white/10" : "text-sm text-gray-200 leading-relaxed"}`}>
                  {p}
                </p>
              ))}
            </div>
          ) : category === "office" && tableRows && tableRows.length > 0 ? (
            <div className="w-full max-w-5xl max-h-[80vh] overflow-auto rounded-2xl border border-white/15 bg-black/70">
              <table className="w-full text-left border-collapse text-xs font-mono">
                <thead className="bg-white/10 sticky top-0">
                  <tr>
                    {tableRows[0].map((cell, cIdx) => (
                      <th key={cIdx} className="px-3 py-2.5 font-bold text-white border-b border-r border-white/10 whitespace-nowrap">
                        {cell || `Col ${cIdx + 1}`}
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody className="divide-y divide-white/10">
                  {tableRows.slice(1).map((row, rIdx) => (
                    <tr key={rIdx} className="hover:bg-white/5">
                      {row.map((cell, cIdx) => (
                        <td key={cIdx} className="px-3 py-2 text-gray-200 border-r border-white/10 whitespace-nowrap">
                          {cell}
                        </td>
                      ))}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : category === "text" && textContent !== null ? (
            <div className="w-full max-w-5xl h-[80vh] overflow-auto p-6 rounded-2xl bg-black/80 border border-white/15 relative">
              <div className="flex justify-end mb-3 sticky top-0">
                <button
                  onClick={() => {
                    navigator.clipboard.writeText(textContent);
                    setCopiedText(true);
                    setTimeout(() => setCopiedText(false), 2000);
                  }}
                  className="px-3 py-1.5 glass-frosted border border-white/15 rounded-lg text-xs font-mono text-white flex items-center gap-1.5"
                >
                  {copiedText ? <Check size={12} /> : <Copy size={12} />}
                  {copiedText ? "Copied" : "Copy All"}
                </button>
              </div>
              <pre className="text-xs font-mono text-gray-200 whitespace-pre-wrap break-words leading-relaxed">
                {textContent}
              </pre>
            </div>
          ) : (
            <div className="text-center p-8 max-w-md glass-frosted rounded-3xl border border-white/15 flex flex-col items-center">
              <div className="p-4 rounded-2xl glass-clear text-white mb-4 border border-white/10">
                {getSmallIcon(activeFile)}
              </div>
              <h2 className="text-lg font-bold mb-1 text-white">{activeFile.fileName}</h2>
              <p className="text-xs font-mono text-gray-400 mb-5">
                {formatSize(activeFile.fileSize)}
              </p>
              <button
                onClick={handleDownloadActive}
                className="w-full py-2.5 bg-white hover:bg-gray-200 text-black font-bold text-xs rounded-xl transition-all flex items-center justify-center gap-2"
              >
                <Download size={14} /> Download File
              </button>
            </div>
          )}
        </main>
      </div>
    </div>
  );
}
