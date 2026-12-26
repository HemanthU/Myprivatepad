"use client";

import { useState, useEffect, useCallback, useRef } from "react";
import { useDropzone } from "react-dropzone";
import { collection, query, where, onSnapshot, doc, setDoc, deleteDoc, getDoc, addDoc } from "firebase/firestore";
import { db } from "@/lib/firebase";
import { FileText, Image as ImageIcon, Archive, File as FileIcon, X, Download, Trash, Eye, UploadCloud, Lock, Search, Flame, Star, Tag, Loader2, ScanText, Copy, ChevronLeft, ChevronRight, Music, Video, Code, Check, LayoutList, LayoutGrid, Share2, Link2, Clock, CheckSquare, Square, Ban, RotateCcw, Sparkles, Radio, Mic, Monitor, Camera, Square as StopIcon, Pencil, Minimize2, Play, Pause, FolderInput } from "lucide-react";
import { QRCodeSVG } from "qrcode.react";
import { formatDistanceToNow } from "date-fns";
import { usePrompt } from "@/hooks/usePrompt";
import { useToast } from "@/hooks/useToast";
import PromptModal from "@/components/ui/PromptModal";
import { AudioPreviewPlayer, VideoPreviewPlayer } from "@/components/ui/MediaPreviewPlayer";
import ThermalReceipt from "@/components/ui/ThermalReceipt";
import P2PReceiveModal from "@/components/ui/P2PReceiveModal";
import { FileListSkeleton, FileGridSkeleton } from "@/components/ui/Skeleton";
import Tesseract from "tesseract.js";
import JSZip from "jszip";
import {
  CHUNK_SIZE,
  MAX_FILE_SIZE,
  TRASH_RETENTION_MS,
  FileMetadata,
  SharedFileLink,
  PptxSlide,
  uint8ToBase64,
  formatSize,
  getFileCategory,
  assembleFileBlob,
  parsePptxSlides,
  parseDocxParagraphs,
  parseCsvTable,
  parseXlsxTable,
  hashPasscode,
  triggerBrowserDownload,
  withRetry,
  compressImageFile,
  uploadToExternalStorage,
  runPool,
  DROP_ICE_SERVERS,
  computeSha256Hex,
  getWebRtcDiagnostics,
} from "@/lib/fileUtils";

export default function PadFiles({
  slug,
  isLocked,
  onGlobalFileDrop,
}: {
  slug: string;
  isLocked: boolean;
  onGlobalFileDrop?: () => void;
}) {
  const [files, setFiles] = useState<FileMetadata[]>([]);
  const [filesLoading, setFilesLoading] = useState(true);
  const [trashedFiles, setTrashedFiles] = useState<FileMetadata[]>([]);
  const [showTrashBin, setShowTrashBin] = useState(false);
  const [uploadingFiles, setUploadingFiles] = useState<{ id: string; name: string; progress: number }[]>([]);
  const [search, setSearch] = useState("");
  const [encryptUploads, setEncryptUploads] = useState(false);
  const [burnUploads, setBurnUploads] = useState(false);
  const [compressImages, setCompressImages] = useState(false);
  const [p2pMode, setP2pMode] = useState(false);
  const [fileExpiry, setFileExpiry] = useState<"never" | "1h" | "24h" | "7d">("never");
  const [recordingVoice, setRecordingVoice] = useState(false);
  const [recordingScreen, setRecordingScreen] = useState(false);
  const [showWebcam, setShowWebcam] = useState(false);
  const mediaRecorderRef = useRef<MediaRecorder | null>(null);
  const cameraInputRef = useRef<HTMLInputElement>(null);
  const webcamVideoRef = useRef<HTMLVideoElement>(null);
  const webcamStreamRef = useRef<MediaStream | null>(null);
  const [previewFile, setPreviewFile] = useState<FileMetadata | null>(null);
  const [previewBlobUrl, setPreviewBlobUrl] = useState<string | null>(null);
  const [showFavoritesOnly, setShowFavoritesOnly] = useState(false);
  const [viewMode, setViewMode] = useState<"list" | "grid">("list");
  const [windowDragActive, setWindowDragActive] = useState(false);
  const [selectedCategory, setSelectedCategory] = useState<"all" | "image" | "audio" | "video" | "document" | "archive">("all");
  const [previewLoading, setPreviewLoading] = useState<string | null>(null);
  const [downloadingFileId, setDownloadingFileId] = useState<string | null>(null);
  const [ocrLoading, setOcrLoading] = useState(false);
  const [ocrResultText, setOcrResultText] = useState<string | null>(null);
  const [textPreviewContent, setTextPreviewContent] = useState<string | null>(null);
  const [pptxSlides, setPptxSlides] = useState<PptxSlide[] | null>(null);
  const [docxParagraphs, setDocxParagraphs] = useState<string[] | null>(null);
  const [tableRows, setTableRows] = useState<string[][] | null>(null);
  const [currentSlideIndex, setCurrentSlideIndex] = useState(0);
  const [previewProgress, setPreviewProgress] = useState(0);
  const [miniPlayer, setMiniPlayer] = useState<{ file: FileMetadata; url: string } | null>(null);
  const [miniPlaying, setMiniPlaying] = useState(true);
  const miniAudioRef = useRef<HTMLAudioElement>(null);
  const audioRef = useRef<HTMLAudioElement>(null);
  const prefsLoadedRef = useRef(false);

  // Load persisted toggle preferences from localStorage
  useEffect(() => {
    try {
      const savedView = localStorage.getItem("padx_pref_files_view");
      if (savedView === "list" || savedView === "grid") setViewMode(savedView);
      const savedCompress = localStorage.getItem("padx_pref_compress_images");
      if (savedCompress !== null) setCompressImages(savedCompress === "true");
      const savedVault = localStorage.getItem("padx_pref_vault_mode");
      if (savedVault !== null) setEncryptUploads(savedVault === "true");
      const savedBurn = localStorage.getItem("padx_pref_burn_mode");
      if (savedBurn !== null) setBurnUploads(savedBurn === "true");
      const savedP2P = localStorage.getItem("padx_pref_p2p_mode");
      if (savedP2P !== null) setP2pMode(savedP2P === "true");
    } catch {}
    prefsLoadedRef.current = true;
  }, []);

  useEffect(() => {
    if (!prefsLoadedRef.current) return;
    try { localStorage.setItem("padx_pref_p2p_mode", String(p2pMode)); } catch {}
  }, [p2pMode]);

  useEffect(() => {
    if (!prefsLoadedRef.current) return;
    try { localStorage.setItem("padx_pref_files_view", viewMode); } catch {}
  }, [viewMode]);
  useEffect(() => {
    if (!prefsLoadedRef.current) return;
    try { localStorage.setItem("padx_pref_compress_images", String(compressImages)); } catch {}
  }, [compressImages]);
  useEffect(() => {
    if (!prefsLoadedRef.current) return;
    try { localStorage.setItem("padx_pref_vault_mode", String(encryptUploads)); } catch {}
  }, [encryptUploads]);
  useEffect(() => {
    if (!prefsLoadedRef.current) return;
    try { localStorage.setItem("padx_pref_burn_mode", String(burnUploads)); } catch {}
  }, [burnUploads]);

  // Multi-select & ZIP bundle state
  const [selectionMode, setSelectionMode] = useState(false);
  const [selectedFileIds, setSelectedFileIds] = useState<string[]>([]);
  const [zipDownloading, setZipDownloading] = useState(false);
  const [renamingFileId, setRenamingFileId] = useState<string | null>(null);
  const [renameValue, setRenameValue] = useState("");

  // Share modal & Active Links Manager state
  const [shareTarget, setShareTarget] = useState<FileMetadata[] | null>(null);
  const [shareLinkId, setShareLinkId] = useState<string | null>(null);
  const [sharePrintKey, setSharePrintKey] = useState(0);
  const [shareExpiry, setShareExpiry] = useState<"10m" | "1h" | "24h" | "7d" | "never">("24h");
  const [shareMaxViews, setShareMaxViews] = useState<number | null>(1);
  const [sharePasscode, setSharePasscode] = useState("");
  const [generatedShareUrl, setGeneratedShareUrl] = useState<string | null>(null);
  const [creatingShareLink, setCreatingShareLink] = useState(false);
  const [sharedLinks, setSharedLinks] = useState<SharedFileLink[]>([]);
  const [showLinksManager, setShowLinksManager] = useState(false);
  const [canNativeShare, setCanNativeShare] = useState(false);

  // WebRTC P2P Direct Beam state (unlimited file size)
  const [beamSession, setBeamSession] = useState<{
    id: string;
    file: File;
    url: string;
    status: "waiting" | "streaming" | "completed" | "error";
    progress: number;
  } | null>(null);
  const [showReceiveBeam, setShowReceiveBeam] = useState(false);
  const [beamPin, setBeamPin] = useState("");
  const [dropPaused, setDropPaused] = useState(false);
  const [dropNetDiag, setDropNetDiag] = useState<{ connectionType: string; rttMs: number | null } | null>(null);
  const dropPausedRef = useRef(false);
  const dropResumeRef = useRef<(() => void) | null>(null);
  const dropChannelRef = useRef<RTCDataChannel | null>(null);
  const bypassP2PRef = useRef(false);
  const beamPcRef = useRef<RTCPeerConnection | null>(null);
  const beamCleanupRef = useRef<(() => void) | null>(null);
  const beamInputRef = useRef<HTMLInputElement>(null);

  // In-memory instant blob cache (0ms subsequent loads)
  const blobCache = useRef<Map<string, string>>(new Map());

  const { prompt, confirm, alert: promptAlert, isOpen, config, handleClose } = usePrompt();
  const { toast } = useToast();

  useEffect(() => {
    setCanNativeShare(typeof navigator !== "undefined" && typeof navigator.share === "function");
  }, []);

  const permanentlyDeleteFile = useCallback(async (file: FileMetadata, silent = false) => {
    if (blobCache.current.has(file.fileId)) {
      const url = blobCache.current.get(file.fileId)!;
      if (url.startsWith("blob:")) window.URL.revokeObjectURL(url);
      blobCache.current.delete(file.fileId);
    }

    if (file.storageProvider && file.storageKey) {
      fetch("/api/storage/delete", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          storageProvider: file.storageProvider,
          storageKey: file.storageKey,
        }),
      }).catch(() => {});
    }

    if (file.chunkCount) {
      const deletePromises = [];
      for (let i = 0; i < file.chunkCount; i++) {
        deletePromises.push(deleteDoc(doc(db, "files", file.fileId, "chunks", i.toString())));
      }
      await Promise.all(deletePromises);
    }
    await deleteDoc(doc(db, "files", file.fileId));
    if (!silent) toast(`"${file.fileName}" permanently deleted.`, "success");
  }, [toast]);

  useEffect(() => {
    const q = query(collection(db, "files"), where("padId", "==", slug));
    const unsubscribe = onSnapshot(q, (snap) => {
      const fetched = snap.docs.map((d) => d.data() as FileMetadata);
      const now = Date.now();
      const active: FileMetadata[] = [];
      const trashed: FileMetadata[] = [];

      for (const f of fetched) {
        if (f.expiresAt && now > new Date(f.expiresAt).getTime()) {
          permanentlyDeleteFile(f, true).catch(() => {});
          continue;
        }
        if (f.deletedAt) {
          const age = now - new Date(f.deletedAt).getTime();
          if (age > TRASH_RETENTION_MS) {
            permanentlyDeleteFile(f, true).catch(() => {});
          } else {
            trashed.push(f);
          }
        } else {
          active.push(f);
        }
      }

      setFiles(active.sort((a, b) => new Date(b.uploadedAt).getTime() - new Date(a.uploadedAt).getTime()));
      setTrashedFiles(trashed.sort((a, b) => new Date(b.deletedAt!).getTime() - new Date(a.deletedAt!).getTime()));
      setFilesLoading(false);
    });
    return unsubscribe;
  }, [slug, permanentlyDeleteFile]);

  // Listen to active shared links for this pad
  useEffect(() => {
    const q = query(collection(db, "oneTimeFileLinks"), where("padId", "==", slug));
    const unsubscribe = onSnapshot(q, (snap) => {
      const fetched = snap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<SharedFileLink, "id">) }));
      setSharedLinks(fetched.sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime()));
    });
    return unsubscribe;
  }, [slug]);

  // Clean up blob URLs on unmount to avoid memory leaks
  useEffect(() => {
    const cache = blobCache.current;
    return () => {
      cache.forEach((url) => {
        if (url.startsWith("blob:")) window.URL.revokeObjectURL(url);
      });
      cache.clear();
    };
  }, []);

  // Keyboard shortcut to close modals & navigate presentation slides
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        if (ocrResultText !== null) {
          setOcrResultText(null);
        } else if (shareTarget) {
          setShareTarget(null);
        } else if (showLinksManager) {
          setShowLinksManager(false);
        } else if (showTrashBin) {
          setShowTrashBin(false);
        } else if (previewFile) {
          handleClosePreview();
        }
      }
      if (previewFile && pptxSlides && pptxSlides.length > 0) {
        if (e.key === "ArrowRight") {
          setCurrentSlideIndex((prev) => Math.min(pptxSlides.length - 1, prev + 1));
        } else if (e.key === "ArrowLeft") {
          setCurrentSlideIndex((prev) => Math.max(0, prev - 1));
        }
      }
    };
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [previewFile, ocrResultText, pptxSlides, shareTarget, showLinksManager, showTrashBin]);

  const readFileAsDataUrl = (blob: Blob): Promise<string> =>
    new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => resolve(reader.result as string);
      reader.onerror = reject;
      reader.readAsDataURL(blob);
    });

  const onDrop = useCallback(
    (acceptedFiles: File[]) => {
      if (p2pMode && !bypassP2PRef.current && acceptedFiles.length > 0) {
        if (acceptedFiles.length === 1) {
          startP2PBeam(acceptedFiles[0]);
        } else {
          toast(`Packaging ${acceptedFiles.length} files for P2P Drop...`, "info");
          const zip = new JSZip();
          acceptedFiles.forEach((f) => zip.file(f.name, f));
          zip
            .generateAsync({ type: "blob", compression: "STORE" })
            .then((blob) => {
              const bundleFile = new File([blob], `padx-drop-${acceptedFiles.length}-files.zip`, {
                type: "application/zip",
              });
              startP2PBeam(bundleFile);
            })
            .catch(() => {
              toast("Failed to package batch for P2P Drop.", "error");
            });
        }
        return;
      }

      const computeExpiresAt = (): string | null => {
        if (fileExpiry === "never") return null;
        const ms =
          fileExpiry === "1h"
            ? 3600 * 1000
            : fileExpiry === "24h"
              ? 24 * 3600 * 1000
              : 7 * 24 * 3600 * 1000;
        return new Date(Date.now() + ms).toISOString();
      };
      const expiresAt = computeExpiresAt();

      runPool(acceptedFiles, 3, async (rawFile) => {
        const file = compressImages ? await compressImageFile(rawFile) : rawFile;

        if (file.size > MAX_FILE_SIZE) {
          toast(`"${file.name}" is too large for Cloud (max 200MB). Toggle P2P Mode for unlimited size!`, "error");
          return;
        }

        const fileId = Math.random().toString(36).substring(2, 15);
        setUploadingFiles((prev) => [...prev, { id: fileId, name: file.name, progress: 10 }]);

        // Instant local blob URL caching: guarantees 0ms preview for this file
        const localBlobUrl = window.URL.createObjectURL(file);
        blobCache.current.set(fileId, localBlobUrl);

        try {
          if (file.size <= CHUNK_SIZE) {
            // Fast direct inline file storage via native ArrayBuffer & uint8ToBase64
            const arrayBuffer = await file.arrayBuffer();
            const chunkBase64 = uint8ToBase64(new Uint8Array(arrayBuffer));
            const dataUrl = `data:${file.type || "application/octet-stream"};base64,${chunkBase64}`;
            setUploadingFiles((prev) => prev.map((f) => (f.id === fileId ? { ...f, progress: 85 } : f)));

            const metadata: FileMetadata = {
              fileId,
              padId: slug,
              fileName: file.name,
              fileType: file.type || "application/octet-stream",
              fileSize: file.size,
              uploadedAt: new Date().toISOString(),
              storagePath: "firestore-inline",
              downloadUrl: dataUrl,
              isEncrypted: encryptUploads,
              isBurnAfterRead: burnUploads,
              expiresAt,
              totalViews: 0,
              totalDownloads: 0,
            };
            await withRetry(() => setDoc(doc(db, "files", fileId), metadata));
          } else {
            // Try direct zero-lag external storage (Supabase / UploadThing / Cloudinary) first
            const external = await uploadToExternalStorage(file, slug, fileId, (p) => {
              setUploadingFiles((prev) => prev.map((f) => (f.id === fileId ? { ...f, progress: p } : f)));
            });

            if (external) {
              const metadata: FileMetadata = {
                fileId,
                padId: slug,
                fileName: file.name,
                fileType: file.type || "application/octet-stream",
                fileSize: file.size,
                uploadedAt: new Date().toISOString(),
                storagePath: external.provider,
                storageProvider: external.provider,
                storageKey: external.storageKey,
                downloadUrl: external.downloadUrl,
                isEncrypted: encryptUploads,
                isBurnAfterRead: burnUploads,
                expiresAt,
                totalViews: 0,
                totalDownloads: 0,
              };
              await withRetry(() => setDoc(doc(db, "files", fileId), metadata));
            } else {
              // Fallback: Streaming high-speed parallel chunked upload (10 workers, no upfront RAM spike)
              const totalChunks = Math.ceil(file.size / CHUNK_SIZE);
              const metadata: FileMetadata = {
                fileId,
                padId: slug,
                fileName: file.name,
                fileType: file.type || "application/octet-stream",
                fileSize: file.size,
                uploadedAt: new Date().toISOString(),
                storagePath: "firestore-chunked",
                storageProvider: "firestore-chunked",
                downloadUrl: "",
                isEncrypted: encryptUploads,
                isBurnAfterRead: burnUploads,
                expiresAt,
                totalViews: 0,
                totalDownloads: 0,
                chunkCount: totalChunks,
              };

              let completed = 0;
              const chunkIndices = Array.from({ length: totalChunks }, (_, i) => i);
              await Promise.all([
                withRetry(() => setDoc(doc(db, "files", fileId), metadata)),
                runPool(chunkIndices, 10, async (i) => {
                  const start = i * CHUNK_SIZE;
                  const end = Math.min(start + CHUNK_SIZE, file.size);
                  const arrayBuffer = await file.slice(start, end).arrayBuffer();
                  const chunkBase64 = uint8ToBase64(new Uint8Array(arrayBuffer));
                  await withRetry(() =>
                    setDoc(doc(db, "files", fileId, "chunks", i.toString()), { data: chunkBase64 })
                  );
                  completed++;
                  const progress = Math.min(95, Math.round((completed / totalChunks) * 95));
                  setUploadingFiles((prev) => prev.map((f) => (f.id === fileId ? { ...f, progress } : f)));
                }),
              ]);
            }
          }

          setUploadingFiles((prev) => prev.filter((f) => f.id !== fileId));
          toast(`"${file.name}" uploaded successfully!`, "success");
        } catch (error: any) {
          toast("Upload failed: " + (error?.message || "Unknown error"), "error");
          setUploadingFiles((prev) => prev.filter((f) => f.id !== fileId));
        }
      });
    },
    [slug, encryptUploads, burnUploads, compressImages, p2pMode, fileExpiry, toast]
  );

  const { getRootProps, getInputProps, isDragActive, open } = useDropzone({ onDrop, noClick: false });

  // Full-window drag-and-drop overlay listener (works even when scrolled down)
  useEffect(() => {
    let dragCounter = 0;
    const onDragEnter = (e: DragEvent) => {
      if (e.dataTransfer?.types?.includes("Files")) {
        dragCounter++;
        setWindowDragActive(true);
      }
    };
    const onDragOver = (e: DragEvent) => {
      if (e.dataTransfer?.types?.includes("Files")) {
        e.preventDefault();
      }
    };
    const onDragLeave = () => {
      dragCounter = Math.max(0, dragCounter - 1);
      if (dragCounter === 0) setWindowDragActive(false);
    };
    const onWindowDrop = (e: DragEvent) => {
      dragCounter = 0;
      setWindowDragActive(false);
      if (e.dataTransfer?.files && e.dataTransfer.files.length > 0) {
        e.preventDefault();
        onGlobalFileDrop?.();
        onDrop(Array.from(e.dataTransfer.files));
      }
    };
    window.addEventListener("dragenter", onDragEnter);
    window.addEventListener("dragover", onDragOver);
    window.addEventListener("dragleave", onDragLeave);
    window.addEventListener("drop", onWindowDrop);
    return () => {
      window.removeEventListener("dragenter", onDragEnter);
      window.removeEventListener("dragover", onDragOver);
      window.removeEventListener("dragleave", onDragLeave);
      window.removeEventListener("drop", onWindowDrop);
    };
  }, [onDrop]);

  // Ctrl+V paste file/screenshot directly on Files tab
  useEffect(() => {
    const handlePaste = (e: ClipboardEvent) => {
      const target = e.target as HTMLElement | null;
      if (target && (target.tagName === "INPUT" || target.tagName === "TEXTAREA" || target.isContentEditable)) {
        return;
      }
      const items = e.clipboardData?.items;
      if (!items) return;
      const pastedFiles: File[] = [];
      for (let i = 0; i < items.length; i++) {
        if (items[i].kind === "file") {
          const f = items[i].getAsFile();
          if (f) pastedFiles.push(f);
        }
      }
      if (pastedFiles.length > 0) {
        e.preventDefault();
        onDrop(pastedFiles);
      }
    };
    window.addEventListener("paste", handlePaste);
    return () => window.removeEventListener("paste", handlePaste);
  }, [onDrop]);

  useEffect(() => {
    const handleShortcut = (e: KeyboardEvent) => {
      if (e.ctrlKey && !e.shiftKey && e.key.toLowerCase() === "u") {
        e.preventDefault();
        open();
      }
    };
    window.addEventListener("keydown", handleShortcut);
    return () => window.removeEventListener("keydown", handleShortcut);
  }, [open]);

  const deleteFile = async (file: FileMetadata) => {
    if (file.isBurnAfterRead) {
      await permanentlyDeleteFile(file);
      return;
    }
    const confirmed = await confirm({
      title: "Move to Recently Deleted",
      message: `Move "${file.fileName}" to Recently Deleted? It will be kept in this pad's bin for 24 hours before permanent deletion.`,
    });
    if (!confirmed) return;

    await setDoc(doc(db, "files", file.fileId), { ...file, deletedAt: new Date().toISOString() }, { merge: true });
    toast(`"${file.fileName}" moved to Recently Deleted (24h).`, "success");
  };

  const restoreFile = async (file: FileMetadata) => {
    await setDoc(doc(db, "files", file.fileId), { ...file, deletedAt: null }, { merge: true });
    toast(`"${file.fileName}" restored!`, "success");
  };

  const emptyTrashBin = async () => {
    if (trashedFiles.length === 0) return;
    const confirmed = await confirm({
      title: "Empty Recently Deleted",
      message: `Permanently delete all ${trashedFiles.length} file(s) from this pad's bin? This cannot be undone.`,
    });
    if (!confirmed) return;
    for (const f of trashedFiles) {
      await permanentlyDeleteFile(f, true);
    }
    toast("Recently Deleted bin emptied.", "success");
  };

  /** Parallel high-speed chunk assembly with in-memory caching + auto-retry */
  const fetchFileBlob = async (file: FileMetadata, onProgress?: (p: number) => void): Promise<string> => {
    if (blobCache.current.has(file.fileId)) {
      if (onProgress) onProgress(100);
      return blobCache.current.get(file.fileId)!;
    }

    const { url } = await assembleFileBlob(file, onProgress);
    blobCache.current.set(file.fileId, url);
    return url;
  };

  const getFileIcon = (type: string, fileName: string = "") => {
    const cat = getFileCategory(type, fileName);
    if (cat === "image") return <ImageIcon size={22} className="text-slate-800 dark:text-white/90" />;
    if (cat === "audio") return <Music size={22} className="text-slate-800 dark:text-white/90" />;
    if (cat === "video") return <Video size={22} className="text-slate-800 dark:text-white/90" />;
    if (cat === "pdf") return <FileText size={22} className="text-slate-800 dark:text-white/90" />;
    if (cat === "office") return <FileText size={22} className="text-slate-800 dark:text-white/90" />;
    if (cat === "text") return <Code size={22} className="text-slate-800 dark:text-white/90" />;
    if (cat === "archive") return <Archive size={22} className="text-slate-800 dark:text-white/90" />;
    return <FileIcon size={22} className="text-slate-600 dark:text-white/70" />;
  };

  const handlePreview = async (file: FileMetadata) => {
    if (file.isBurnAfterRead) {
      const confirmed = await confirm({ title: "Burn After Read", message: "Viewing this file will delete it permanently. Continue?" });
      if (!confirmed) return;
    }

    // Instant modal open (<5ms)
    setPreviewFile(file);
    setTextPreviewContent(null);
    setPptxSlides(null);
    setDocxParagraphs(null);
    setTableRows(null);
    setCurrentSlideIndex(0);
    setPreviewLoading(file.fileId);

    // If cached in memory or direct CDN URL for streamable media, show immediately in 0ms!
    const category = getFileCategory(file.fileType, file.fileName);
    const isCached = blobCache.current.has(file.fileId);
    const isDirectStreamable =
      !isCached &&
      file.downloadUrl?.startsWith("https://") &&
      ["image", "audio", "video", "pdf"].includes(category);

    if (isCached) {
      setPreviewBlobUrl(blobCache.current.get(file.fileId)!);
      setPreviewProgress(100);
    } else if (isDirectStreamable) {
      setPreviewBlobUrl(file.downloadUrl);
      setPreviewProgress(100);
    } else {
      setPreviewBlobUrl(null);
      setPreviewProgress(0);
    }

    try {
      const blobUrl = isDirectStreamable
        ? file.downloadUrl
        : await fetchFileBlob(file, (p) => setPreviewProgress(p));
      setPreviewBlobUrl(blobUrl);

      // Fast text fetch for code / plain text files
      if (category === "text") {
        const response = await fetch(blobUrl);
        const text = await response.text();
        setTextPreviewContent(text);
      }

      // Client-side PPTX, DOCX, XLSX, CSV extraction
      const lowerName = file.fileName.toLowerCase();
      if (lowerName.endsWith(".pptx")) {
        const slides = await parsePptxSlides(blobUrl);
        setPptxSlides(slides);
      } else if (lowerName.endsWith(".docx")) {
        const paragraphs = await parseDocxParagraphs(blobUrl);
        setDocxParagraphs(paragraphs);
      } else if (lowerName.endsWith(".xlsx")) {
        const rows = await parseXlsxTable(blobUrl);
        setTableRows(rows);
      } else if (lowerName.endsWith(".csv")) {
        const rows = await parseCsvTable(blobUrl);
        setTableRows(rows);
      }

      // Non-blocking fire-and-forget stats increment
      setDoc(doc(db, "files", file.fileId), { ...file, totalViews: (file.totalViews || 0) + 1 }, { merge: true }).catch(() => {});
    } catch (e: any) {
      toast("Preview failed: " + (e?.message || "Unknown error"), "error");
    } finally {
      setPreviewLoading(null);
    }
  };

  const handleDownload = async (file: FileMetadata) => {
    if (file.isBurnAfterRead) {
      const confirmed = await confirm({ title: "Burn After Read", message: "Downloading this file will delete it permanently. Continue?" });
      if (!confirmed) return;
    }

    setDownloadingFileId(file.fileId);
    try {
      let url = await fetchFileBlob(file);
      // If it's a data URL, convert to clean blob
      if (url.startsWith("data:")) {
        const resp = await fetch(url);
        const blob = await resp.blob();
        url = window.URL.createObjectURL(blob);
      }
      const a = document.createElement("a");
      a.style.display = "none";
      a.href = url;
      a.download = file.fileName;
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);

      // Non-blocking fire-and-forget stats increment
      setDoc(doc(db, "files", file.fileId), { ...file, totalDownloads: (file.totalDownloads || 0) + 1 }, { merge: true }).catch(() => {});

      if (file.isBurnAfterRead) await deleteFile(file);
    } catch (e: any) {
      toast("Download failed: " + (e?.message || "Try again"), "error");
    } finally {
      setDownloadingFileId(null);
    }
  };

  const handleClosePreview = () => {
    if (previewFile?.isBurnAfterRead) deleteFile(previewFile);
    setPreviewFile(null);
    setPreviewBlobUrl(null);
    setPreviewProgress(0);
    setTextPreviewContent(null);
    setPptxSlides(null);
    setDocxParagraphs(null);
    setTableRows(null);
    setCurrentSlideIndex(0);
  };

  const handleScanText = async (file: FileMetadata) => {
    try {
      setOcrLoading(true);
      const url = previewBlobUrl || await fetchFileBlob(file);
      const { data: { text } } = await Tesseract.recognize(url, "eng");
      setOcrLoading(false);
      if (text?.trim()) setOcrResultText(text);
      else await promptAlert({ title: "Scanned Text", message: "No text found in image." });
    } catch {
      setOcrLoading(false);
      await promptAlert({ title: "OCR Failed", message: "Failed to scan text from image." });
    }
  };

  const toggleFavorite = async (file: FileMetadata) => {
    const next = !file.isFavorite;
    setFiles((prev) => prev.map((f) => (f.fileId === file.fileId ? { ...f, isFavorite: next } : f)));
    await setDoc(doc(db, "files", file.fileId), { ...file, isFavorite: next }, { merge: true });
  };

  const addTag = async (file: FileMetadata) => {
    const tag = await prompt({ title: "Add Tag", placeholder: "Enter a tag (e.g. urgent, draft)" });
    if (!tag) return;
    const currentTags = file.tags || [];
    if (!currentTags.includes(tag.toLowerCase())) {
      const updatedTags = [...currentTags, tag.toLowerCase()];
      setFiles((prev) => prev.map((f) => (f.fileId === file.fileId ? { ...f, tags: updatedTags } : f)));
      await setDoc(doc(db, "files", file.fileId), { ...file, tags: updatedTags }, { merge: true });
    }
  };

  const removeTag = async (file: FileMetadata, tagToRemove: string) => {
    const updatedTags = (file.tags || []).filter((t) => t !== tagToRemove);
    setFiles((prev) => prev.map((f) => (f.fileId === file.fileId ? { ...f, tags: updatedTags } : f)));
    await setDoc(doc(db, "files", file.fileId), { ...file, tags: updatedTags }, { merge: true });
  };

  const startRename = (file: FileMetadata) => {
    setRenamingFileId(file.fileId);
    setRenameValue(file.fileName);
  };

  const commitRename = async (file: FileMetadata) => {
    const trimmed = renameValue.trim();
    setRenamingFileId(null);
    if (!trimmed || trimmed === file.fileName) return;
    setFiles((prev) => prev.map((f) => (f.fileId === file.fileId ? { ...f, fileName: trimmed } : f)));
    try {
      await setDoc(doc(db, "files", file.fileId), { fileName: trimmed }, { merge: true });
      toast(`Renamed to "${trimmed}"`, "success");
    } catch {
      setFiles((prev) => prev.map((f) => (f.fileId === file.fileId ? { ...f, fileName: file.fileName } : f)));
      toast("Rename failed", "error");
    }
  };

  const syncShareLinkDoc = async (
    id: string,
    targetFiles: FileMetadata[],
    expiry: "10m" | "1h" | "24h" | "7d" | "never",
    maxViews: number | null,
    passcode: string
  ) => {
    const now = Date.now();
    const expiryMsMap: Record<string, number> = {
      "10m": 10 * 60 * 1000,
      "1h": 60 * 60 * 1000,
      "24h": 24 * 60 * 60 * 1000,
      "7d": 7 * 24 * 60 * 60 * 1000,
    };
    const expiresAt = expiry === "never" ? null : new Date(now + expiryMsMap[expiry]).toISOString();
    const passcodeHash = passcode.trim() ? await hashPasscode(passcode) : null;
    const isBundle = targetFiles.length > 1;

    const linkDoc: SharedFileLink = {
      id,
      padId: slug,
      fileId: isBundle ? undefined : targetFiles[0].fileId,
      fileIds: isBundle ? targetFiles.map((f) => f.fileId) : undefined,
      fileName: isBundle ? `${targetFiles.length} files bundle` : targetFiles[0].fileName,
      createdAt: new Date(now).toISOString(),
      expiresAt,
      maxViews,
      views: 0,
      used: false,
      revoked: false,
      passcodeHash,
    };

    const cleanDoc = Object.fromEntries(
      Object.entries(linkDoc).filter(([, v]) => v !== undefined)
    );
    await setDoc(doc(db, "oneTimeFileLinks", id), cleanDoc, { merge: true });
  };

  const openShareModal = (targetFiles: FileMetadata[]) => {
    const id = Math.random().toString(36).substring(2, 11);
    const url = `${window.location.origin}/file/${id}`;
    setShareTarget(targetFiles);
    setShareLinkId(id);
    setShareExpiry("24h");
    setShareMaxViews(1);
    setSharePasscode("");
    setGeneratedShareUrl(url);
    setSharePrintKey((prev) => prev + 1);
    syncShareLinkDoc(id, targetFiles, "24h", 1, "").catch(() => {});
  };

  const updateLiveShareOption = async (
    nextExpiry: "10m" | "1h" | "24h" | "7d" | "never",
    nextMaxViews: number | null,
    nextPasscode: string
  ) => {
    if (!shareTarget || !shareLinkId) return;
    setSharePrintKey((prev) => prev + 1);
    try {
      await syncShareLinkDoc(shareLinkId, shareTarget, nextExpiry, nextMaxViews, nextPasscode);
    } catch {
      toast("Failed to update share rules", "error");
    }
  };

  const handleNativeShare = async (url: string, title: string, singleFile?: FileMetadata) => {
    if (!navigator.share) return;
    try {
      if (singleFile && blobCache.current.has(singleFile.fileId)) {
        const cachedUrl = blobCache.current.get(singleFile.fileId)!;
        const resp = await fetch(cachedUrl);
        const blob = await resp.blob();
        const fileObj = new File([blob], singleFile.fileName, {
          type: singleFile.fileType || "application/octet-stream",
        });
        if (navigator.canShare?.({ files: [fileObj] })) {
          await navigator.share({ title, text: "Shared via PadX", files: [fileObj] });
          return;
        }
      }
      await navigator.share({ title, text: "Open this secure file on PadX", url });
    } catch {
      // User dismissed share sheet
    }
  };

  const handleDownloadZip = async (targetFiles: FileMetadata[]) => {
    if (targetFiles.length === 0) return;
    setZipDownloading(true);
    try {
      const zip = new JSZip();
      await runPool(targetFiles, 4, async (f) => {
        const url = await fetchFileBlob(f);
        const resp = await fetch(url);
        const blob = await resp.blob();
        zip.file(f.fileName, blob);
      });
      const zipBlob = await zip.generateAsync({ type: "blob" });
      const zipUrl = window.URL.createObjectURL(zipBlob);
      triggerBrowserDownload(zipUrl, `${slug}-files.zip`);
      setTimeout(() => window.URL.revokeObjectURL(zipUrl), 10000);
      toast(`Downloaded ${targetFiles.length} files as ZIP!`, "success");
    } catch (e: any) {
      toast("ZIP download failed: " + (e?.message || "Try again"), "error");
    } finally {
      setZipDownloading(false);
    }
  };

  const handleBulkDelete = async () => {
    if (selectedFileIds.length === 0) return;
    const confirmed = await confirm({
      title: "Move Selected to Recently Deleted",
      message: `Move ${selectedFileIds.length} selected file(s) to Recently Deleted (kept for 24 hours)?`,
    });
    if (!confirmed) return;

    const toDelete = files.filter((f) => selectedFileIds.includes(f.fileId));
    const nowIso = new Date().toISOString();
    for (const file of toDelete) {
      if (file.isBurnAfterRead) {
        await permanentlyDeleteFile(file, true);
      } else {
        await setDoc(doc(db, "files", file.fileId), { ...file, deletedAt: nowIso }, { merge: true });
      }
    }
    setSelectedFileIds([]);
    setSelectionMode(false);
    toast(`Moved ${toDelete.length} file(s) to Recently Deleted (24h).`, "success");
  };

  const handleTransferToPad = async (mode: "move" | "copy") => {
    if (selectedFileIds.length === 0) return;
    const rawTarget = await prompt({
      title: mode === "move" ? "Move Files to Pad" : "Copy Files to Pad",
      placeholder: "Enter target pad slug (e.g. notes2)",
    });
    if (!rawTarget) return;
    const targetSlug = rawTarget.trim().toLowerCase().replace(/[^a-z0-9-_]/g, "");
    if (!targetSlug || targetSlug === slug) {
      toast("Please enter a different valid pad slug.", "error");
      return;
    }

    const targets = files.filter((f) => selectedFileIds.includes(f.fileId));
    try {
      await runPool(targets, 4, async (f) => {
        if (mode === "move") {
          await setDoc(doc(db, "files", f.fileId), { padId: targetSlug }, { merge: true });
        } else {
          const newId = Math.random().toString(36).substring(2, 15);
          const { fileId: _oldId, ...rest } = f;
          await setDoc(doc(db, "files", newId), {
            ...rest,
            fileId: newId,
            padId: targetSlug,
            uploadedAt: new Date().toISOString(),
          });
          if (f.chunkCount) {
            const indices = Array.from({ length: f.chunkCount }, (_, i) => i);
            await runPool(indices, 8, async (idx) => {
              const snap = await getDoc(doc(db, "files", f.fileId, "chunks", idx.toString()));
              if (snap.exists()) {
                await setDoc(doc(db, "files", newId, "chunks", idx.toString()), snap.data());
              }
            });
          }
        }
      });
      setSelectedFileIds([]);
      setSelectionMode(false);
      toast(`${mode === "move" ? "Moved" : "Copied"} ${targets.length} file(s) to #${targetSlug}!`, "success");
    } catch (e: any) {
      toast("Transfer failed: " + (e?.message || "Try again"), "error");
    }
  };

  const toggleFileSelection = (fileId: string) => {
    setSelectedFileIds((prev) =>
      prev.includes(fileId) ? prev.filter((id) => id !== fileId) : [...prev, fileId]
    );
  };

  const handleRevokeLink = async (link: SharedFileLink) => {
    await setDoc(doc(db, "oneTimeFileLinks", link.id), { ...link, revoked: true }, { merge: true });
    toast("Share link revoked.", "success");
  };

  const stopP2PBeam = useCallback(() => {
    dropPausedRef.current = false;
    setDropPaused(false);
    setDropNetDiag(null);
    dropResumeRef.current?.();
    dropResumeRef.current = null;
    dropChannelRef.current = null;
    if (beamCleanupRef.current) {
      beamCleanupRef.current();
      beamCleanupRef.current = null;
    }
    if (beamPcRef.current) {
      beamPcRef.current.close();
      beamPcRef.current = null;
    }
    if (beamSession?.id) {
      deleteDoc(doc(db, "files", `beam_${beamSession.id}`)).catch(() => {});
    }
    setBeamSession(null);
  }, [beamSession]);

  const toggleDropPause = () => {
    const next = !dropPausedRef.current;
    dropPausedRef.current = next;
    setDropPaused(next);
    if (dropChannelRef.current?.readyState === "open") {
      dropChannelRef.current.send(JSON.stringify({ __CTRL__: next ? "PAUSE" : "RESUME" }));
    }
    if (!next) {
      dropResumeRef.current?.();
      dropResumeRef.current = null;
    }
  };

  const startP2PBeam = async (file: File) => {
    if (beamCleanupRef.current) beamCleanupRef.current();
    if (beamPcRef.current) beamPcRef.current.close();
    dropPausedRef.current = false;
    setDropPaused(false);
    setDropNetDiag(null);

    const chars = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
    let beamId = "";
    for (let i = 0; i < 6; i++) {
      beamId += chars[Math.floor(Math.random() * chars.length)];
    }
    const beamUrl = `${window.location.origin}/drop/${beamId}`;
    setBeamSession({ id: beamId, file, url: beamUrl, status: "waiting", progress: 0 });

    const sha256Promise = computeSha256Hex(file);

    try {
      const pc = new RTCPeerConnection(DROP_ICE_SERVERS);
      beamPcRef.current = pc;

      const channel = pc.createDataChannel("file-beam");
      channel.binaryType = "arraybuffer";
      channel.bufferedAmountLowThreshold = 4 * 1024 * 1024;
      dropChannelRef.current = channel;

      const diagInterval = setInterval(async () => {
        if (pc.connectionState === "connected") {
          setDropNetDiag(await getWebRtcDiagnostics(pc));
        }
      }, 2000);

      channel.onopen = async () => {
        setBeamSession((prev) => (prev ? { ...prev, status: "streaming", progress: 0 } : null));
        setDropNetDiag(await getWebRtcDiagnostics(pc));
        const SLAB_SIZE = 4 * 1024 * 1024;
        const FRAME_SIZE = 128 * 1024;
        const HIGH_WATER = 8 * 1024 * 1024;
        let offset = 0;
        let lastUiTick = Date.now();

        while (offset < file.size) {
          if (channel.readyState !== "open") break;
          if (dropPausedRef.current) {
            await new Promise<void>((resolve) => {
              dropResumeRef.current = resolve;
            });
            if (channel.readyState !== "open") break;
          }
          const slabEnd = Math.min(offset + SLAB_SIZE, file.size);
          const slabBuf = await file.slice(offset, slabEnd).arrayBuffer();
          const slabBytes = new Uint8Array(slabBuf);

          for (let pos = 0; pos < slabBytes.byteLength; pos += FRAME_SIZE) {
            if (channel.readyState !== "open") break;
            if (dropPausedRef.current) {
              await new Promise<void>((resolve) => {
                dropResumeRef.current = resolve;
              });
              if (channel.readyState !== "open") break;
            }
            if (channel.bufferedAmount > HIGH_WATER) {
              await new Promise<void>((resolve) => {
                const onLow = () => {
                  channel.removeEventListener("bufferedamountlow", onLow);
                  resolve();
                };
                channel.addEventListener("bufferedamountlow", onLow);
              });
            }
            const frame = slabBytes.subarray(pos, Math.min(pos + FRAME_SIZE, slabBytes.byteLength));
            channel.send(frame);
            offset += frame.byteLength;

            const now = Date.now();
            if (now - lastUiTick >= 250) {
              const pct = Math.min(100, Math.round((offset / file.size) * 100));
              setBeamSession((prev) => (prev ? { ...prev, progress: pct } : null));
              lastUiTick = now;
            }
          }
        }

        clearInterval(diagInterval);
        if (channel.readyState === "open") {
          const sha256 = await sha256Promise;
          channel.send(JSON.stringify({ __EOF__: true, sha256 }));
          setBeamSession((prev) => (prev ? { ...prev, status: "completed", progress: 100 } : null));
          toast(`P2P Drop "${file.name}" complete!`, "success");
        }
      };

      const beamDocId = `beam_${beamId}`;

      pc.onicecandidate = (e) => {
        if (e.candidate) {
          addDoc(collection(db, "files", beamDocId, "senderCandidates"), e.candidate.toJSON()).catch(() => {});
        }
      };

      const offer = await pc.createOffer();
      await pc.setLocalDescription(offer);

      const pinHash = beamPin.trim() ? await hashPasscode(beamPin.trim()) : null;
      const beamRef = doc(db, "files", beamDocId);
      await setDoc(beamRef, {
        padId: "__beam__",
        sourcePadId: slug,
        fileName: file.name,
        fileSize: file.size,
        fileType: file.type || "application/octet-stream",
        offer: { type: offer.type, sdp: offer.sdp },
        pinHash,
        createdAt: new Date().toISOString(),
      });

      let answerApplied = false;
      const unsubRoom = onSnapshot(beamRef, (snap) => {
        const d = snap.data();
        if (d?.answer && !answerApplied) {
          answerApplied = true;
          pc.setRemoteDescription(new RTCSessionDescription(d.answer)).catch(() => {});
        }
      });

      const unsubCand = onSnapshot(collection(db, "files", beamDocId, "receiverCandidates"), (snap) => {
        snap.docChanges().forEach((change) => {
          if (change.type === "added") {
            pc.addIceCandidate(new RTCIceCandidate(change.doc.data())).catch(() => {});
          }
        });
      });

      beamCleanupRef.current = () => {
        unsubRoom();
        unsubCand();
      };
      toast(`P2P Drop code "${beamId}" ready! Keep this tab open until transfer finishes.`, "info");
    } catch {
      setBeamSession((prev) => (prev ? { ...prev, status: "error" } : null));
    }
  };

  const toggleVoiceMemo = async () => {
    if (recordingVoice && mediaRecorderRef.current) {
      mediaRecorderRef.current.stop();
      setRecordingVoice(false);
      return;
    }
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      const recorder = new MediaRecorder(stream);
      const chunks: Blob[] = [];
      recorder.ondataavailable = (e) => {
        if (e.data.size > 0) chunks.push(e.data);
      };
      recorder.onstop = () => {
        stream.getTracks().forEach((t) => t.stop());
        const blob = new Blob(chunks, { type: "audio/webm" });
        const file = new File([blob], `voice-memo-${Date.now()}.webm`, { type: "audio/webm" });
        onDrop([file]);
      };
      mediaRecorderRef.current = recorder;
      recorder.start();
      setRecordingVoice(true);
      toast("Recording voice memo... Click again to stop & upload.", "info");
    } catch {
      toast("Microphone access denied or unavailable.", "error");
    }
  };

  const closeWebcamModal = useCallback(() => {
    if (webcamStreamRef.current) {
      webcamStreamRef.current.getTracks().forEach((t) => t.stop());
      webcamStreamRef.current = null;
    }
    setShowWebcam(false);
  }, []);

  const openCameraModal = async () => {
    if (!navigator.mediaDevices?.getUserMedia) {
      cameraInputRef.current?.click();
      return;
    }
    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        video: { facingMode: "environment" },
      });
      webcamStreamRef.current = stream;
      setShowWebcam(true);
      setTimeout(() => {
        if (webcamVideoRef.current) {
          webcamVideoRef.current.srcObject = stream;
        }
      }, 60);
    } catch {
      cameraInputRef.current?.click();
    }
  };

  const captureWebcamPhoto = () => {
    const video = webcamVideoRef.current;
    if (!video) return;
    const canvas = document.createElement("canvas");
    canvas.width = video.videoWidth || 1280;
    canvas.height = video.videoHeight || 720;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;
    ctx.drawImage(video, 0, 0, canvas.width, canvas.height);
    canvas.toBlob(
      (blob) => {
        if (!blob) return;
        const file = new File([blob], `photo-${Date.now()}.jpg`, { type: "image/jpeg" });
        closeWebcamModal();
        onDrop([file]);
      },
      "image/jpeg",
      0.92
    );
  };

  const toggleScreenRecord = async () => {
    if (recordingScreen && mediaRecorderRef.current) {
      mediaRecorderRef.current.stop();
      setRecordingScreen(false);
      return;
    }
    try {
      const stream = await navigator.mediaDevices.getDisplayMedia({ video: true, audio: true });
      const recorder = new MediaRecorder(stream);
      const chunks: Blob[] = [];
      recorder.ondataavailable = (e) => {
        if (e.data.size > 0) chunks.push(e.data);
      };
      recorder.onstop = () => {
        stream.getTracks().forEach((t) => t.stop());
        const blob = new Blob(chunks, { type: "video/webm" });
        const file = new File([blob], `screen-clip-${Date.now()}.webm`, { type: "video/webm" });
        onDrop([file]);
      };
      stream.getVideoTracks()[0]?.addEventListener("ended", () => {
        if (recorder.state !== "inactive") recorder.stop();
        setRecordingScreen(false);
      });
      mediaRecorderRef.current = recorder;
      recorder.start();
      setRecordingScreen(true);
      toast("Recording screen... Click Stop to save & upload.", "info");
    } catch {
      toast("Screen recording cancelled or unavailable.", "error");
    }
  };

  const handleDeleteLink = async (linkId: string) => {
    await deleteDoc(doc(db, "oneTimeFileLinks", linkId));
    toast("Share link removed.", "success");
  };

  const totalStorageBytes = files.reduce((acc, f) => acc + (f.fileSize || 0), 0);

  const filteredFiles = files.filter((f) => {
    const matchesSearch = f.fileName.toLowerCase().includes(search.toLowerCase()) || (f.tags && f.tags.some((t) => t.includes(search.toLowerCase())));
    const matchesFavorite = showFavoritesOnly ? f.isFavorite : true;
    return matchesSearch && matchesFavorite;
  });

  const images = filteredFiles.filter((f) => getFileCategory(f.fileType, f.fileName) === "image");
  const audios = filteredFiles.filter((f) => getFileCategory(f.fileType, f.fileName) === "audio");
  const videos = filteredFiles.filter((f) => getFileCategory(f.fileType, f.fileName) === "video");
  const documents = filteredFiles.filter((f) => ["pdf", "office", "text"].includes(getFileCategory(f.fileType, f.fileName)));
  const archives = filteredFiles.filter((f) => ["archive", "other"].includes(getFileCategory(f.fileType, f.fileName)));

  const activeCategoryFiles = filteredFiles.filter((f) => {
    if (selectedCategory === "all") return true;
    const cat = getFileCategory(f.fileType, f.fileName);
    if (selectedCategory === "document") return ["pdf", "office", "text"].includes(cat);
    if (selectedCategory === "archive") return cat === "archive" || cat === "other";
    return cat === selectedCategory;
  });

  const getCategoryBadge = (cat: string) => {
    const cls = "px-2 py-0.5 rounded-md bg-slate-900/10 dark:bg-white/10 border border-slate-300 dark:border-white/20 text-slate-900 dark:text-white text-[10px] font-bold uppercase tracking-wider";
    switch (cat) {
      case "image":
        return <span className={cls}>Image</span>;
      case "audio":
        return <span className={cls}>Audio</span>;
      case "video":
        return <span className={cls}>Video</span>;
      case "pdf":
      case "office":
      case "text":
        return <span className={cls}>Document</span>;
      case "archive":
        return <span className={cls}>Archive</span>;
      default:
        return <span className="px-2 py-0.5 rounded-md bg-slate-900/5 dark:bg-white/5 border border-slate-300 dark:border-white/10 text-slate-600 dark:text-gray-400 text-[10px] font-bold uppercase tracking-wider">File</span>;
    }
  };

  const FileListRow = ({ f }: { f: FileMetadata }) => {
    const category = getFileCategory(f.fileType, f.fileName);
    const isSelected = selectedFileIds.includes(f.fileId);
    const isCompact = true;
    return (
      <div
        onClick={() => selectionMode && toggleFileSelection(f.fileId)}
        className={`flex flex-col sm:grid sm:grid-cols-12 gap-3 px-4 sm:px-5 ${isCompact ? "py-2" : "py-3.5"} items-start sm:items-center transition-all group border-b border-slate-200 dark:border-white/[0.06] last:border-b-0 ${
          selectionMode ? "cursor-pointer" : ""
        } ${isSelected ? "bg-slate-900/10 dark:bg-white/10" : "hover:bg-slate-900/[0.04] dark:hover:bg-white/[0.04]"}`}
      >
        {/* Name & Icon + Hover Quick-Peek */}
        <div className="sm:col-span-5 flex items-center gap-3 w-full min-w-0 relative">
          {selectionMode && (
            <button
              type="button"
              onClick={(e) => { e.stopPropagation(); toggleFileSelection(f.fileId); }}
              className="text-slate-900 dark:text-white shrink-0"
            >
              {isSelected ? <CheckSquare size={17} /> : <Square size={17} className="text-slate-400 dark:text-gray-400" />}
            </button>
          )}
          <div className="relative group/thumb shrink-0">
            <div className={`${isCompact ? "w-7 h-7" : "w-9 h-9"} rounded-xl glass-clear flex items-center justify-center border border-slate-300/70 dark:border-white/10 overflow-hidden transition-transform group-hover:scale-105`}>
              {category === "image" && f.downloadUrl?.startsWith("data:") && !f.isEncrypted ? (
                <img src={f.downloadUrl} alt={f.fileName} className="w-full h-full object-cover" onError={(e) => { (e.target as HTMLImageElement).style.display = "none"; }} />
              ) : (
                getFileIcon(f.fileType, f.fileName)
              )}
            </div>
            {category === "image" && f.downloadUrl?.startsWith("data:") && !f.isEncrypted && (
              <div className="pointer-events-none opacity-0 group-hover/thumb:opacity-100 scale-95 group-hover/thumb:scale-100 transition-all duration-150 absolute left-11 top-1/2 -translate-y-1/2 z-40 w-36 h-36 rounded-2xl overflow-hidden border border-slate-300 dark:border-white/25 shadow-2xl bg-white dark:bg-black p-1 hidden sm:block">
                <img src={f.downloadUrl} alt={f.fileName} className="w-full h-full object-cover rounded-xl" />
              </div>
            )}
          </div>
          <div className="min-w-0 flex-1">
            <div className="flex items-center gap-2">
              {renamingFileId === f.fileId ? (
                <input
                  autoFocus
                  value={renameValue}
                  onChange={(e) => setRenameValue(e.target.value)}
                  onClick={(e) => e.stopPropagation()}
                  onBlur={() => commitRename(f)}
                  onKeyDown={(e) => {
                    if (e.key === "Enter") { e.preventDefault(); commitRename(f); }
                    if (e.key === "Escape") { e.stopPropagation(); setRenamingFileId(null); }
                  }}
                  className="px-2 py-0.5 rounded-lg glass-clear border border-slate-400 dark:border-white/40 text-sm font-semibold text-foreground outline-none w-full max-w-[240px]"
                />
              ) : (
                <span
                  className="font-semibold text-sm text-foreground truncate cursor-pointer hover:opacity-75 transition-opacity"
                  onClick={(e) => { if (!selectionMode) { e.stopPropagation(); handlePreview(f); } }}
                  onDoubleClick={(e) => { e.stopPropagation(); startRename(f); }}
                  title={`${f.fileName} (double-click to rename)`}
                >
                  {f.fileName}
                </span>
              )}
              {f.isEncrypted && <span title="Vault Encrypted"><Lock size={12} className="text-slate-700 dark:text-white shrink-0" /></span>}
              {f.isBurnAfterRead && <span title="Burn After Read"><Flame size={12} className="text-orange-500 dark:text-orange-400 shrink-0" /></span>}
              {f.expiresAt && (
                <span
                  title={`Auto-expires ${formatDistanceToNow(new Date(f.expiresAt), { addSuffix: true })}`}
                  className="inline-flex items-center gap-0.5 text-[9px] font-mono px-1.5 py-0.5 rounded glass-clear text-amber-600 dark:text-amber-400 border border-amber-500/20 shrink-0"
                >
                  <Clock size={9} /> {formatDistanceToNow(new Date(f.expiresAt))}
                </span>
              )}
              {f.chunkCount && <span className="text-[9px] text-slate-700 dark:text-white/80 font-mono px-1 py-0.2 rounded glass-clear shrink-0">{f.chunkCount}x</span>}
            </div>
            {!isCompact && f.tags && f.tags.length > 0 && (
              <div className="flex flex-wrap gap-1 mt-1">
                {f.tags.map((t) => (
                  <span key={t} className="px-1.5 py-0.2 glass-clear text-slate-800 dark:text-white/90 rounded text-[9px] font-medium flex items-center gap-1 border border-slate-300 dark:border-white/15">
                    {t}
                    <X size={9} className="cursor-pointer opacity-50 hover:opacity-100 transition-opacity" onClick={(e) => { e.stopPropagation(); removeTag(f, t); }} />
                  </span>
                ))}
              </div>
            )}
          </div>
        </div>

        {/* Category */}
        <div className="sm:col-span-2 hidden sm:flex items-center">
          {getCategoryBadge(category)}
        </div>

        {/* Size & Date */}
        <div className="sm:col-span-2 flex items-center gap-2 text-xs font-mono text-slate-600 dark:text-gray-400">
          <span>{formatSize(f.fileSize)}</span>
          <span className="text-slate-400 dark:text-gray-500">•</span>
          <span className="text-[11px] truncate">{formatDistanceToNow(new Date(f.uploadedAt))} ago</span>
        </div>

        {/* Action Buttons */}
        <div className="sm:col-span-3 flex items-center justify-end gap-1.5 w-full sm:w-auto mt-2 sm:mt-0" onClick={(e) => e.stopPropagation()}>
          <button 
            onClick={() => handlePreview(f)} 
            disabled={previewLoading === f.fileId} 
            className="flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-slate-900/10 hover:bg-slate-900/20 dark:bg-white/15 dark:hover:bg-white/25 text-slate-900 dark:text-white border border-slate-300 dark:border-white/30 text-xs font-semibold transition-all shadow-sm disabled:opacity-50"
            title="Instant Preview"
          >
            {previewLoading === f.fileId ? <Loader2 size={13} className="animate-spin" /> : <Eye size={13} />}
            <span>{previewLoading === f.fileId ? "Loading..." : "Preview"}</span>
          </button>
          <button onClick={() => openShareModal([f])} className="p-1.5 glass-clear hover:glass-frosted rounded-xl text-slate-600 hover:text-slate-900 dark:text-gray-400 dark:hover:text-white transition-colors border border-slate-300/70 dark:border-white/10" title="Share File">
            <Share2 size={13} />
          </button>
          <button onClick={() => handleDownload(f)} disabled={downloadingFileId === f.fileId} className="p-1.5 glass-clear hover:glass-frosted rounded-xl text-slate-600 hover:text-slate-900 dark:text-gray-400 dark:hover:text-white transition-colors border border-slate-300/70 dark:border-white/10 disabled:opacity-50" title="Download">
            {downloadingFileId === f.fileId ? <Loader2 size={13} className="animate-spin" /> : <Download size={14} />}
          </button>
          <button onClick={() => toggleFavorite(f)} className="p-1.5 glass-clear hover:glass-frosted rounded-xl text-slate-600 dark:text-gray-400 hover:text-yellow-500 transition-colors border border-slate-300/70 dark:border-white/10" title="Favorite">
            <Star size={14} className={f.isFavorite ? "fill-yellow-400 text-yellow-500 dark:text-yellow-400" : ""} />
          </button>
          <button onClick={() => addTag(f)} className="p-1.5 glass-clear hover:glass-frosted rounded-xl text-slate-600 hover:text-slate-900 dark:text-gray-400 dark:hover:text-white transition-colors border border-slate-300/70 dark:border-white/10" title="Add Tag">
            <Tag size={13} />
          </button>
          <button onClick={() => startRename(f)} className="p-1.5 glass-clear hover:glass-frosted rounded-xl text-slate-600 hover:text-slate-900 dark:text-gray-400 dark:hover:text-white transition-colors border border-slate-300/70 dark:border-white/10" title="Rename File">
            <Pencil size={13} />
          </button>
          <button onClick={() => deleteFile(f)} className="p-1.5 bg-red-500/10 hover:bg-red-500/20 text-red-600 dark:text-red-400 rounded-xl transition-colors border border-red-500/20" title="Move to Bin (24h)">
            <Trash size={13} />
          </button>
        </div>
      </div>
    );
  };

  const FileCard = ({ f }: { f: FileMetadata }) => {
    const category = getFileCategory(f.fileType, f.fileName);
    const isSelected = selectedFileIds.includes(f.fileId);
    return (
      <div
        onClick={() => selectionMode && toggleFileSelection(f.fileId)}
        className={`glass-frosted border rounded-2xl p-4.5 flex flex-col hover:shadow-2xl hover:-translate-y-0.5 transition-all duration-200 group relative overflow-hidden ${
          selectionMode ? "cursor-pointer" : ""
        } ${isSelected ? "border-slate-900/60 dark:border-white/60 bg-slate-900/10 dark:bg-white/10" : "border-slate-300/70 dark:border-white/12 hover:border-slate-400 dark:hover:border-white/30"}`}
      >
        <div className="absolute top-0 left-0 right-0 h-[1.5px] bg-gradient-to-r from-transparent via-slate-400/30 dark:via-white/30 to-transparent pointer-events-none" />
        <div className="flex items-start justify-between mb-3">
          <div className="flex items-center gap-2.5">
            {selectionMode && (
              <button
                type="button"
                onClick={(e) => { e.stopPropagation(); toggleFileSelection(f.fileId); }}
                className="text-slate-900 dark:text-white shrink-0"
              >
                {isSelected ? <CheckSquare size={17} /> : <Square size={17} className="text-slate-400 dark:text-gray-400" />}
              </button>
            )}
            <div className="p-2.5 glass-clear rounded-xl overflow-hidden flex items-center justify-center w-11 h-11 shrink-0 border border-slate-300/70 dark:border-white/10">
              {category === "image" && f.downloadUrl?.startsWith("data:") && !f.isEncrypted ? (
                <img src={f.downloadUrl} alt={f.fileName} className="w-10 h-10 object-cover rounded-md" onError={(e) => { (e.target as HTMLImageElement).style.display = "none"; }} />
              ) : (
                getFileIcon(f.fileType, f.fileName)
              )}
            </div>
          </div>
          <div className="flex gap-1.5 items-center ml-2" onClick={(e) => e.stopPropagation()}>
            {getCategoryBadge(category)}
            {f.isEncrypted && <span title="Vault Encrypted"><Lock size={12} className="text-slate-800 dark:text-white" /></span>}
            {f.isBurnAfterRead && <span title="Burn After Read"><Flame size={12} className="text-orange-500 dark:text-orange-400" /></span>}
            {f.expiresAt && (
              <span
                title={`Auto-expires ${formatDistanceToNow(new Date(f.expiresAt), { addSuffix: true })}`}
                className="inline-flex items-center gap-0.5 text-[9px] font-mono px-1.5 py-0.5 rounded glass-clear text-amber-600 dark:text-amber-400 border border-amber-500/20"
              >
                <Clock size={9} /> {formatDistanceToNow(new Date(f.expiresAt))}
              </span>
            )}
            {f.chunkCount && <span className="text-[9px] text-slate-700 dark:text-white/80 font-mono px-1.5 py-0.5 rounded glass-clear">{f.chunkCount}x</span>}
            <button onClick={() => toggleFavorite(f)} className="p-1 hover:bg-slate-900/10 dark:hover:bg-white/10 rounded-lg transition-colors">
              <Star size={14} className={f.isFavorite ? "fill-yellow-400 text-yellow-500 dark:text-yellow-400" : "text-slate-400 dark:text-gray-400"} />
            </button>
          </div>
        </div>
        {renamingFileId === f.fileId ? (
          <input
            autoFocus
            value={renameValue}
            onChange={(e) => setRenameValue(e.target.value)}
            onClick={(e) => e.stopPropagation()}
            onBlur={() => commitRename(f)}
            onKeyDown={(e) => {
              if (e.key === "Enter") { e.preventDefault(); commitRename(f); }
              if (e.key === "Escape") { e.stopPropagation(); setRenamingFileId(null); }
            }}
            className="w-full px-2 py-0.5 mb-1 rounded-lg glass-clear border border-slate-400 dark:border-white/40 text-sm font-semibold text-foreground outline-none"
          />
        ) : (
          <h4
            className="font-semibold text-sm line-clamp-1 break-all mb-1 text-foreground cursor-pointer hover:opacity-75 transition-opacity"
            onClick={(e) => { if (!selectionMode) { e.stopPropagation(); handlePreview(f); } }}
            onDoubleClick={(e) => { e.stopPropagation(); startRename(f); }}
            title={`${f.fileName} (double-click to rename)`}
          >
            {f.fileName}
          </h4>
        )}

        <div className="flex flex-wrap gap-1 mb-2 min-h-[20px]">
          {f.tags?.map((t) => (
            <span key={t} className="px-2 py-0.5 glass-clear text-slate-800 dark:text-white/90 rounded-md text-[10px] font-medium flex items-center gap-1 border border-slate-300 dark:border-white/15">
              {t}
              <X size={10} className="cursor-pointer opacity-50 hover:opacity-100 transition-opacity" onClick={(e) => { e.stopPropagation(); removeTag(f, t); }} />
            </span>
          ))}
        </div>

        <p className="text-xs text-slate-600 dark:text-gray-400 mb-3.5 font-mono">{formatSize(f.fileSize)} • {formatDistanceToNow(new Date(f.uploadedAt))} ago</p>

        <div className="mt-auto flex items-center gap-1.5 pt-2.5 border-t border-slate-200 dark:border-white/10" onClick={(e) => e.stopPropagation()}>
          <button 
            onClick={() => handlePreview(f)} 
            disabled={previewLoading === f.fileId} 
            className="flex-1 py-1.5 bg-slate-900/10 hover:bg-slate-900/20 dark:bg-white/15 dark:hover:bg-white/25 text-slate-900 dark:text-white border border-slate-300 dark:border-white/30 rounded-xl text-xs font-semibold flex justify-center items-center gap-1.5 transition-all shadow-sm disabled:opacity-50"
          >
            {previewLoading === f.fileId ? <Loader2 size={13} className="animate-spin" /> : <Eye size={13} />}
            <span>{previewLoading === f.fileId ? "Loading..." : "Preview"}</span>
          </button>
          <button onClick={() => openShareModal([f])} className="p-1.5 glass-clear hover:glass-frosted rounded-xl text-slate-600 dark:text-gray-400 hover:text-foreground transition-colors border border-slate-300/70 dark:border-white/10" title="Share File">
            <Share2 size={13} />
          </button>
          <button onClick={() => addTag(f)} className="p-1.5 glass-clear hover:glass-frosted rounded-xl text-slate-600 dark:text-gray-400 hover:text-foreground transition-colors border border-slate-300/70 dark:border-white/10" title="Add Tag">
            <Tag size={13} />
          </button>
          <button onClick={() => startRename(f)} className="p-1.5 glass-clear hover:glass-frosted rounded-xl text-slate-600 dark:text-gray-400 hover:text-foreground transition-colors border border-slate-300/70 dark:border-white/10" title="Rename File">
            <Pencil size={13} />
          </button>
          <button onClick={() => handleDownload(f)} disabled={downloadingFileId === f.fileId} className="p-1.5 glass-clear hover:glass-frosted rounded-xl text-slate-600 dark:text-gray-400 hover:text-foreground transition-colors border border-slate-300/70 dark:border-white/10 disabled:opacity-50" title="Download">
            {downloadingFileId === f.fileId ? <Loader2 size={13} className="animate-spin" /> : <Download size={13} />}
          </button>
          <button onClick={() => deleteFile(f)} className="p-1.5 bg-red-500/10 hover:bg-red-500/20 text-red-600 dark:text-red-400 rounded-xl transition-colors border border-red-500/20" title="Move to Bin (24h)">
            <Trash size={13} />
          </button>
        </div>
      </div>
    );
  };

  const previewCategory = previewFile ? getFileCategory(previewFile.fileType, previewFile.fileName) : null;

  return (
    <div className="w-full flex flex-col gap-6 animate-in fade-in slide-in-from-bottom-4 duration-300">
      <PromptModal isOpen={isOpen} config={config} onClose={handleClose} />

      {/* Full-Window Drag-and-Drop Overlay */}
      {windowDragActive && (
        <div className="fixed inset-0 z-[150] bg-slate-900/40 dark:bg-black/75 backdrop-blur-xl flex items-center justify-center p-6 pointer-events-none animate-in fade-in duration-150">
          <div className="max-w-md w-full rounded-3xl border-2 border-dashed border-slate-900/60 dark:border-white/60 glass-frosted p-10 text-center shadow-2xl flex flex-col items-center gap-3">
            <div className="p-4 rounded-2xl bg-slate-900 text-white dark:bg-white dark:text-black shadow-lg">
              <UploadCloud size={36} />
            </div>
            <p className="text-lg font-extrabold text-slate-900 dark:text-white">Drop files anywhere to upload</p>
            <p className="text-xs text-slate-600 dark:text-gray-400 font-mono">Uploading directly to #{slug} (max 200MB)</p>
          </div>
        </div>
      )}

      {/* Ultra-Fast Drop Zone */}
      <div
        {...getRootProps()}
        className={`w-full rounded-3xl p-8 sm:p-12 text-center cursor-pointer transition-all duration-300 relative overflow-hidden group glass-frosted border ${
          isDragActive 
            ? "border-slate-900/50 dark:border-white/50 bg-slate-900/10 dark:bg-white/10 shadow-[0_0_40px_rgba(255,255,255,0.1)] scale-[1.01]" 
            : "border-slate-300/80 dark:border-white/15 hover:border-slate-400 dark:hover:border-white/35 hover:shadow-[0_12px_40px_rgba(0,0,0,0.15)] dark:hover:shadow-[0_12px_40px_rgba(0,0,0,0.6)]"
        }`}
      >
        <div className="absolute top-0 left-0 right-0 h-[2px] bg-gradient-to-r from-transparent via-slate-400/30 dark:via-white/30 to-transparent pointer-events-none" />
        <input {...getInputProps()} />
        <div className="flex flex-col items-center justify-center gap-4">
          <div className={`p-4 rounded-2xl transition-all duration-300 ${
            isDragActive 
              ? "bg-slate-900 text-white dark:bg-white dark:text-black scale-110 shadow-lg" 
              : "bg-slate-900/10 text-slate-900 dark:bg-white/10 dark:text-white group-hover:scale-110 group-hover:bg-slate-900/15 dark:group-hover:bg-white/20"
          }`}>
            <UploadCloud size={38} />
          </div>
          <div>
            <p className="text-xl sm:text-2xl font-extrabold tracking-tight mb-1 text-foreground">
              {isDragActive ? "Drop files to upload instantly" : "Drag & Drop or Paste any file here"}
            </p>
            <p className="text-slate-600 dark:text-gray-400 text-sm font-medium">
              Images • Music • Video • PDF • Code • Documents • Archives
            </p>
            <p className="text-xs text-slate-600 dark:text-white/60 font-mono mt-1.5 flex flex-wrap items-center justify-center gap-2">
              <span>Auto-Retry Upload Engine</span>
              <span>•</span>
              <span>Max 200MB (Unlimited via P2P)</span>
              <span>•</span>
              <span className="px-2 py-0.5 rounded-md glass-clear border border-slate-300/70 dark:border-white/10 text-[10px] uppercase font-sans tracking-wide">Ctrl + U / Ctrl + V</span>
            </p>
          </div>

          {/* Interactive Mode Options - Frosted Glass Toggle Pills */}
          <div className="flex flex-wrap items-center justify-center gap-2.5 mt-3" onClick={(e) => e.stopPropagation()}>
            <button
              type="button"
              onClick={() => setEncryptUploads(!encryptUploads)}
              className={`flex items-center gap-2.5 px-3.5 py-2 rounded-2xl text-xs font-semibold transition-all duration-200 border ${
                encryptUploads
                  ? "bg-slate-900/15 border-slate-900 text-slate-900 dark:bg-white/15 dark:border-white dark:text-white shadow-lg"
                  : "glass-clear border-slate-300/80 dark:border-white/10 text-slate-600 dark:text-gray-400 hover:text-foreground"
              }`}
            >
              <Lock size={14} className={encryptUploads ? "text-slate-900 dark:text-white" : "text-slate-500 dark:text-gray-400"} />
              <span>Vault Mode</span>
              <div className={`w-7 h-4 rounded-full transition-colors flex items-center p-0.5 ${
                encryptUploads ? "bg-slate-900 dark:bg-white justify-end" : "bg-gray-400/40 dark:bg-gray-600/40 justify-start"
              }`}>
                <div className="w-3 h-3 rounded-full bg-white dark:bg-black shadow-sm" />
              </div>
            </button>

            <button
              type="button"
              onClick={() => setBurnUploads(!burnUploads)}
              className={`flex items-center gap-2.5 px-3.5 py-2 rounded-2xl text-xs font-semibold transition-all duration-200 border ${
                burnUploads
                  ? "bg-orange-500/15 border-orange-500 dark:border-orange-400 text-orange-600 dark:text-orange-400 shadow-lg shadow-orange-500/20"
                  : "glass-clear border-slate-300/80 dark:border-white/10 text-slate-600 dark:text-gray-400 hover:text-foreground"
              }`}
            >
              <Flame size={14} className={burnUploads ? "text-orange-500 dark:text-orange-400" : "text-slate-500 dark:text-gray-400"} />
              <span>Burn After Read</span>
              <div className={`w-7 h-4 rounded-full transition-colors flex items-center p-0.5 ${
                burnUploads ? "bg-orange-500 justify-end" : "bg-gray-400/40 dark:bg-gray-600/40 justify-start"
              }`}>
                <div className="w-3 h-3 rounded-full bg-white shadow-sm" />
              </div>
            </button>

            <button
              type="button"
              onClick={() => setCompressImages(!compressImages)}
              className={`flex items-center gap-2.5 px-3.5 py-2 rounded-2xl text-xs font-semibold transition-all duration-200 border ${
                compressImages
                  ? "bg-slate-900/15 border-slate-900 text-slate-900 dark:bg-white/15 dark:border-white dark:text-white shadow-lg"
                  : "glass-clear border-slate-300/80 dark:border-white/10 text-slate-600 dark:text-gray-400 hover:text-foreground"
              }`}
              title="Automatically compress large photos before uploading"
            >
              <Sparkles size={14} className={compressImages ? "text-slate-900 dark:text-white" : "text-slate-500 dark:text-gray-400"} />
              <span>Compress Images</span>
              <div className={`w-7 h-4 rounded-full transition-colors flex items-center p-0.5 ${
                compressImages ? "bg-slate-900 dark:bg-white justify-end" : "bg-gray-400/40 dark:bg-gray-600/40 justify-start"
              }`}>
                <div className="w-3 h-3 rounded-full bg-white dark:bg-black shadow-sm" />
              </div>
            </button>

            <button
              type="button"
              onClick={() => setP2pMode(!p2pMode)}
              className={`flex items-center gap-2.5 px-3.5 py-2 rounded-2xl text-xs font-semibold transition-all duration-200 border ${
                p2pMode
                  ? "bg-emerald-500/15 border-emerald-500 dark:border-emerald-400 text-emerald-700 dark:text-emerald-400 shadow-lg"
                  : "glass-clear border-slate-300/80 dark:border-white/10 text-slate-600 dark:text-gray-400 hover:text-foreground"
              }`}
              title="Stream dropped/selected files directly via 6-char P2P code (no size limit)"
            >
              <Radio size={14} className={p2pMode ? "text-emerald-600 dark:text-emerald-400" : "text-slate-500 dark:text-gray-400"} />
              <span>P2P Mode</span>
              <div className={`w-7 h-4 rounded-full transition-colors flex items-center p-0.5 ${
                p2pMode ? "bg-emerald-500 justify-end" : "bg-gray-400/40 dark:bg-gray-600/40 justify-start"
              }`}>
                <div className="w-3 h-3 rounded-full bg-white shadow-sm" />
              </div>
            </button>

            {p2pMode && (
              <div className="relative flex items-center">
                <Lock size={12} className="absolute left-2.5 text-emerald-600 dark:text-emerald-400 pointer-events-none" />
                <input
                  type="password"
                  inputMode="numeric"
                  maxLength={8}
                  value={beamPin}
                  onChange={(e) => setBeamPin(e.target.value)}
                  placeholder="Drop PIN"
                  className="w-24 pl-7 pr-2.5 py-2 rounded-2xl glass-clear border border-emerald-500/40 text-xs font-mono text-foreground placeholder:text-slate-400 outline-none"
                  title="Optional PIN lock for P2P Drop"
                />
              </div>
            )}

            <div className="flex items-center gap-1 px-2.5 py-1.5 rounded-2xl glass-clear border border-slate-300/80 dark:border-white/10 text-xs font-semibold">
              <Clock size={13} className={fileExpiry !== "never" ? "text-amber-500" : "text-slate-500 dark:text-gray-400"} />
              <span className="text-[11px] text-slate-600 dark:text-gray-400 mr-0.5">Expiry:</span>
              {(["never", "1h", "24h", "7d"] as const).map((opt) => (
                <button
                  key={opt}
                  type="button"
                  onClick={() => setFileExpiry(opt)}
                  className={`px-2 py-0.5 rounded-xl text-[11px] font-bold transition-all ${
                    fileExpiry === opt
                      ? "bg-slate-900 text-white dark:bg-white dark:text-black shadow-sm"
                      : "text-slate-600 dark:text-gray-400 hover:text-foreground"
                  }`}
                >
                  {opt === "never" ? "Off" : opt}
                </button>
              ))}
            </div>
          </div>

          {/* Quick Capture & P2P Receive Bar */}
          <div className="flex flex-wrap items-center justify-center gap-2 mt-1" onClick={(e) => e.stopPropagation()}>
            <input
              ref={cameraInputRef}
              type="file"
              accept="image/*"
              capture="environment"
              className="hidden"
              onChange={(e) => {
                const f = e.target.files?.[0];
                if (f) onDrop([f]);
                e.target.value = "";
              }}
            />
            <button
              type="button"
              onClick={openCameraModal}
              className="flex items-center gap-1.5 px-3 py-1.5 rounded-xl glass-clear hover:glass-frosted border border-slate-300/70 dark:border-white/10 text-xs font-semibold text-slate-700 dark:text-gray-300 hover:text-foreground"
            >
              <Camera size={13} /> Take Photo
            </button>
            <button
              type="button"
              onClick={toggleScreenRecord}
              className={`flex items-center gap-1.5 px-3 py-1.5 rounded-xl border text-xs font-semibold transition-all ${
                recordingScreen
                  ? "bg-red-500/20 border-red-500 text-red-600 dark:text-red-400 animate-pulse"
                  : "glass-clear hover:glass-frosted border-slate-300/70 dark:border-white/10 text-slate-700 dark:text-gray-300 hover:text-foreground"
              }`}
            >
              {recordingScreen ? <StopIcon size={13} /> : <Monitor size={13} />}
              {recordingScreen ? "Stop Screen" : "Record Screen"}
            </button>
            <button
              type="button"
              onClick={toggleVoiceMemo}
              className={`flex items-center gap-1.5 px-3 py-1.5 rounded-xl border text-xs font-semibold transition-all ${
                recordingVoice
                  ? "bg-red-500/20 border-red-500 text-red-600 dark:text-red-400 animate-pulse"
                  : "glass-clear hover:glass-frosted border-slate-300/70 dark:border-white/10 text-slate-700 dark:text-gray-300 hover:text-foreground"
              }`}
            >
              {recordingVoice ? <StopIcon size={13} /> : <Mic size={13} />}
              {recordingVoice ? "Stop Voice" : "Voice Memo"}
            </button>
            <button
              type="button"
              onClick={() => setShowReceiveBeam(true)}
              className="flex items-center gap-1.5 px-3 py-1.5 rounded-xl glass-clear hover:glass-frosted border border-slate-300/70 dark:border-white/10 text-xs font-semibold text-slate-700 dark:text-gray-300 hover:text-foreground"
            >
              <Radio size={13} /> Receive Drop Code
            </button>
          </div>
        </div>
      </div>

      {/* Concurrent Upload Progress */}
      {uploadingFiles.length > 0 && (
        <div className="w-full glass-frosted border border-slate-300 dark:border-white/20 rounded-2xl p-4.5 flex flex-col gap-3 shadow-lg animate-in fade-in slide-in-from-top-2">
          <div className="flex items-center gap-2.5 text-foreground">
            <Loader2 className="animate-spin" size={17} />
            <h4 className="font-bold text-xs uppercase tracking-wider">Uploading {uploadingFiles.length} file{uploadingFiles.length > 1 ? "s" : ""}...</h4>
          </div>
          {uploadingFiles.map((f) => (
            <div key={f.id} className="flex flex-col gap-1.5">
              <div className="flex items-center justify-between text-xs font-medium text-foreground">
                <span className="truncate flex-1 max-w-[80%] text-foreground">{f.name}</span>
                <span className="font-mono text-foreground font-bold">{Math.round(f.progress)}%</span>
              </div>
              <div className="w-full bg-slate-300/60 dark:bg-white/10 rounded-full h-1.5 overflow-hidden">
                <div className="bg-gradient-to-r from-slate-600 to-slate-900 dark:from-white/40 dark:to-white h-full rounded-full transition-all duration-200" style={{ width: `${f.progress}%` }} />
              </div>
            </div>
          ))}
        </div>
      )}

      {/* Category Pills & View Switcher */}
      {(files.length > 0 || trashedFiles.length > 0) && (
        <div className="w-full flex flex-col gap-3.5">
          {/* Search bar & Favorites / Select / Links / Bin */}
          <div className="w-full flex flex-wrap sm:flex-nowrap gap-2.5">
            <div className="relative flex-1 min-w-[200px]">
              <Search className="absolute left-4 top-1/2 -translate-y-1/2 text-slate-500 dark:text-gray-400" size={17} />
              <input 
                value={search} 
                onChange={(e) => setSearch(e.target.value)} 
                placeholder="Search by file name or tags..." 
                className="w-full pl-11 pr-4 py-2.5 rounded-2xl glass-frosted border border-slate-300/80 dark:border-white/15 focus:border-slate-500 dark:focus:border-white/40 outline-none text-sm transition-all text-foreground placeholder:text-slate-500 dark:placeholder:text-gray-500" 
              />
            </div>
            <button 
              onClick={() => setShowFavoritesOnly(!showFavoritesOnly)} 
              className={`px-3.5 py-2.5 rounded-2xl border flex items-center justify-center gap-2 text-xs font-semibold transition-all ${
                showFavoritesOnly 
                  ? "bg-yellow-500/15 border-yellow-500 dark:border-yellow-400 text-yellow-700 dark:text-yellow-400 shadow-sm" 
                  : "glass-frosted border-slate-300/80 dark:border-white/15 text-slate-600 dark:text-gray-400 hover:text-foreground"
              }`}
            >
              <Star size={14} className={showFavoritesOnly ? "fill-current" : ""} /> Starred ({files.filter(f => f.isFavorite).length})
            </button>
            <button
              onClick={() => {
                setSelectionMode(!selectionMode);
                if (selectionMode) setSelectedFileIds([]);
              }}
              className={`px-3.5 py-2.5 rounded-2xl border flex items-center justify-center gap-2 text-xs font-semibold transition-all ${
                selectionMode
                  ? "bg-slate-900/15 border-slate-900 text-slate-900 dark:bg-white/20 dark:border-white dark:text-white shadow-sm"
                  : "glass-frosted border-slate-300/80 dark:border-white/15 text-slate-600 dark:text-gray-400 hover:text-foreground"
              }`}
            >
              <CheckSquare size={14} /> {selectionMode ? "Done" : "Select"}
            </button>
            <button
              onClick={() => setShowLinksManager(true)}
              className="px-3.5 py-2.5 rounded-2xl glass-frosted border border-slate-300/80 dark:border-white/15 text-slate-700 dark:text-gray-300 hover:text-foreground hover:border-slate-400 dark:hover:border-white/35 flex items-center justify-center gap-2 text-xs font-semibold transition-all"
            >
              <Link2 size={14} /> Links ({sharedLinks.filter((l) => !l.revoked).length})
            </button>
            <button
              onClick={() => setShowTrashBin(true)}
              className="px-3.5 py-2.5 rounded-2xl glass-frosted border border-slate-300/80 dark:border-white/15 text-slate-700 dark:text-gray-300 hover:text-foreground hover:border-slate-400 dark:hover:border-white/35 flex items-center justify-center gap-2 text-xs font-semibold transition-all"
              title="Recently Deleted (kept 24h in this pad)"
            >
              <Trash size={14} /> Bin ({trashedFiles.length})
            </button>
          </div>

          {/* Multi-Select Batch Action Bar */}
          {selectionMode && (
            <div className="w-full glass-frosted border border-slate-300 dark:border-white/25 rounded-2xl px-4 py-3 flex flex-wrap items-center justify-between gap-3 animate-in fade-in slide-in-from-top-2">
              <div className="flex items-center gap-3">
                <span className="text-xs font-bold text-foreground">
                  {selectedFileIds.length} selected
                </span>
                <button
                  onClick={() => {
                    if (selectedFileIds.length === activeCategoryFiles.length) {
                      setSelectedFileIds([]);
                    } else {
                      setSelectedFileIds(activeCategoryFiles.map((f) => f.fileId));
                    }
                  }}
                  className="text-xs font-semibold text-slate-700 dark:text-gray-300 hover:text-foreground underline"
                >
                  {selectedFileIds.length === activeCategoryFiles.length ? "Deselect All" : "Select All"}
                </button>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <button
                  disabled={selectedFileIds.length === 0 || zipDownloading}
                  onClick={() => handleDownloadZip(files.filter((f) => selectedFileIds.includes(f.fileId)))}
                  className="px-3.5 py-1.5 rounded-xl glass-clear hover:glass-frosted border border-slate-300 dark:border-white/20 text-foreground text-xs font-semibold flex items-center gap-1.5 disabled:opacity-40 transition-all"
                >
                  {zipDownloading ? <Loader2 size={13} className="animate-spin" /> : <Archive size={13} />}
                  Download ZIP
                </button>
                <button
                  disabled={selectedFileIds.length === 0}
                  onClick={async () => {
                    const targets = files.filter((f) => selectedFileIds.includes(f.fileId));
                    if (targets.length === 0) return;
                    if (targets.length === 1) {
                      const url = await fetchFileBlob(targets[0]);
                      const resp = await fetch(url);
                      const blob = await resp.blob();
                      startP2PBeam(
                        new File([blob], targets[0].fileName, {
                          type: targets[0].fileType || "application/octet-stream",
                        })
                      );
                      return;
                    }
                    toast(`Preparing ${targets.length} files for P2P Drop...`, "info");
                    const zip = new JSZip();
                    await runPool(targets, 4, async (f) => {
                      const url = await fetchFileBlob(f);
                      const resp = await fetch(url);
                      const blob = await resp.blob();
                      zip.file(f.fileName, blob);
                    });
                    const zipBlob = await zip.generateAsync({ type: "blob", compression: "STORE" });
                    startP2PBeam(
                      new File([zipBlob], `padx-drop-${targets.length}-files.zip`, {
                        type: "application/zip",
                      })
                    );
                  }}
                  className="px-3.5 py-1.5 rounded-xl glass-clear hover:glass-frosted border border-emerald-500/30 text-emerald-700 dark:text-emerald-400 text-xs font-bold flex items-center gap-1.5 disabled:opacity-40 transition-all"
                >
                  <Radio size={13} /> Drop P2P
                </button>
                <button
                  disabled={selectedFileIds.length === 0}
                  onClick={() => openShareModal(files.filter((f) => selectedFileIds.includes(f.fileId)))}
                  className="px-3.5 py-1.5 rounded-xl bg-slate-900 text-white dark:bg-white dark:text-black hover:opacity-90 text-xs font-bold flex items-center gap-1.5 disabled:opacity-40 transition-all"
                >
                  <Share2 size={13} /> Share Bundle
                </button>
                <button
                  disabled={selectedFileIds.length === 0}
                  onClick={() => handleTransferToPad("copy")}
                  className="px-3 py-1.5 rounded-xl glass-clear hover:glass-frosted border border-slate-300 dark:border-white/20 text-foreground text-xs font-semibold flex items-center gap-1.5 disabled:opacity-40 transition-all"
                  title="Copy selected files to another #pad"
                >
                  <FolderInput size={13} /> Copy to #pad
                </button>
                <button
                  disabled={selectedFileIds.length === 0}
                  onClick={() => handleTransferToPad("move")}
                  className="px-3 py-1.5 rounded-xl glass-clear hover:glass-frosted border border-slate-300 dark:border-white/20 text-foreground text-xs font-semibold flex items-center gap-1.5 disabled:opacity-40 transition-all"
                  title="Move selected files to another #pad"
                >
                  <FolderInput size={13} /> Move to #pad
                </button>
                <button
                  disabled={selectedFileIds.length === 0}
                  onClick={handleBulkDelete}
                  className="px-3 py-1.5 rounded-xl bg-red-500/15 hover:bg-red-500/25 text-red-600 dark:text-red-400 border border-red-500/25 text-xs font-semibold flex items-center gap-1.5 disabled:opacity-40 transition-all"
                >
                  <Trash size={13} /> Delete
                </button>
              </div>
            </div>
          )}

          {/* Filter Pills & View Mode Bar */}
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 w-full">
            {/* Category Filter Pills */}
            <div className="flex items-center gap-1.5 overflow-x-auto scrollbar-hide py-1">
              {[
                { id: "all", label: "All Files", count: filteredFiles.length },
                { id: "image", label: "Images", count: images.length },
                { id: "audio", label: "Audio", count: audios.length },
                { id: "video", label: "Video", count: videos.length },
                { id: "document", label: "Docs", count: documents.length },
                { id: "archive", label: "Archives", count: archives.length },
              ].map((pill) => (
                <button
                  key={pill.id}
                  onClick={() => setSelectedCategory(pill.id as any)}
                  className={`px-3 py-1.5 rounded-xl text-xs font-semibold whitespace-nowrap transition-all border flex items-center gap-1.5 ${
                    selectedCategory === pill.id
                      ? "glass-frosted border-slate-900/40 dark:border-white/40 text-foreground shadow-sm"
                      : "glass-clear border-slate-300/70 dark:border-white/10 text-slate-600 dark:text-gray-400 hover:text-foreground hover:border-slate-400 dark:hover:border-white/20"
                  }`}
                >
                  <span>{pill.label}</span>
                  <span className={`text-[10px] px-1.5 py-0.2 rounded-full font-mono ${
                    selectedCategory === pill.id ? "bg-slate-900/15 dark:bg-white/20 text-foreground" : "bg-slate-900/5 dark:bg-white/10 text-slate-600 dark:text-gray-300"
                  }`}>
                    {pill.count}
                  </span>
                </button>
              ))}
            </div>

            {/* Storage Pill + Density & View Mode Toggle */}
            <div className="flex items-center gap-2 shrink-0 self-end sm:self-auto">
              <span className="px-2.5 py-1.5 rounded-xl glass-clear border border-slate-300/70 dark:border-white/10 text-[11px] font-mono text-slate-600 dark:text-gray-400">
                {formatSize(totalStorageBytes)} • {files.length} {files.length === 1 ? "file" : "files"}
              </span>

              <div className="flex items-center gap-1 glass-clear p-1 rounded-xl border border-slate-300/70 dark:border-white/10">
                <button
                  onClick={() => setViewMode("list")}
                  className={`p-1.5 rounded-lg transition-all ${
                    viewMode === "list" ? "glass-frosted text-foreground shadow-sm" : "text-slate-500 dark:text-gray-400 hover:text-foreground"
                  }`}
                  title="List View"
                >
                  <LayoutList size={16} />
                </button>
                <button
                  onClick={() => setViewMode("grid")}
                  className={`p-1.5 rounded-lg transition-all ${
                    viewMode === "grid" ? "glass-frosted text-foreground shadow-sm" : "text-slate-500 dark:text-gray-400 hover:text-foreground"
                  }`}
                  title="Grid Cards View"
                >
                  <LayoutGrid size={16} />
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* File Storage Display (Skeleton / List / Grid) */}
      <div className="w-full">
        {filesLoading && (viewMode === "list" ? <FileListSkeleton rows={4} /> : <FileGridSkeleton cards={6} />)}

        {!filesLoading && files.length > 0 && activeCategoryFiles.length > 0 && (
          viewMode === "list" ? (
            <div className="w-full glass-frosted border border-slate-300/80 dark:border-white/12 rounded-2xl overflow-hidden shadow-xl">
              {/* Table Column Header */}
              <div className="hidden sm:grid grid-cols-12 gap-3 px-5 py-3 text-[11px] font-bold uppercase tracking-wider text-slate-600 dark:text-gray-400 glass-clear border-b border-slate-200 dark:border-white/10">
                <div className="col-span-5">File Name & Tags</div>
                <div className="col-span-2">Type</div>
                <div className="col-span-2">Size & Age</div>
                <div className="col-span-3 text-right">Actions</div>
              </div>
              {/* Table Rows */}
              <div className="divide-y divide-slate-200 dark:divide-white/[0.06]">
                {activeCategoryFiles.map((f) => (
                  <FileListRow key={f.fileId} f={f} />
                ))}
              </div>
            </div>
          ) : (
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
              {activeCategoryFiles.map((f) => (
                <FileCard key={f.fileId} f={f} />
              ))}
            </div>
          )
        )}

        {!filesLoading && files.length > 0 && activeCategoryFiles.length === 0 && (
          <div className="text-center py-12 glass-frosted border border-slate-300/80 dark:border-white/10 rounded-2xl flex flex-col items-center gap-2">
            <Search size={32} className="opacity-40 text-slate-500 dark:text-gray-400" />
            <p className="text-sm font-semibold text-slate-700 dark:text-gray-300">No files found matching this category or search.</p>
            <button onClick={() => { setSelectedCategory("all"); setSearch(""); }} className="text-xs text-foreground underline hover:opacity-80">
              Clear filters
            </button>
          </div>
        )}

        {!filesLoading && files.length === 0 && (
          <div className="text-center py-16 text-slate-600 dark:text-gray-400 border border-dashed border-slate-300 dark:border-white/15 rounded-3xl flex flex-col items-center gap-3">
            <UploadCloud size={40} className="opacity-40 text-slate-700 dark:text-white" />
            <p className="font-medium text-sm text-slate-700 dark:text-gray-300">No files uploaded to this pad yet.</p>
            <p className="text-xs text-slate-500 dark:text-gray-500">Supports fast direct upload for images, audio, video, PDF, code & more (up to 100MB)</p>
          </div>
        )}
      </div>

      {/* High-Performance Instant Preview Modal */}
      {previewFile && (
        <div className="fixed inset-0 z-50 bg-black/80 backdrop-blur-xl flex flex-col items-center justify-center p-0 sm:p-6 animate-in fade-in duration-150">
          <div className="w-full max-w-5xl h-full sm:max-h-[92vh] glass-frosted/95 backdrop-blur-3xl border border-white/15 sm:rounded-3xl shadow-2xl flex flex-col overflow-hidden">

            {/* Modal Header */}
            <div className="p-4 sm:p-5 border-b border-white/10 flex flex-col sm:flex-row sm:items-center justify-between shrink-0 gap-3 bg-transparent">
              <div className="flex items-center gap-3">
                <button onClick={handleClosePreview} className="p-2 -ml-2 rounded-full glass-clear hover:glass-frosted transition-colors flex items-center gap-1 font-semibold text-foreground text-xs" title="Close Preview (Esc)">
                  <ChevronLeft size={20} /> <span className="hidden sm:inline">Back</span>
                </button>
                <div className="p-2 glass-clear rounded-xl hidden sm:flex border border-white/10">{getFileIcon(previewFile.fileType, previewFile.fileName)}</div>
                <div>
                  <h3 className="font-bold text-sm sm:text-base leading-tight line-clamp-1 text-white">{previewFile.fileName}</h3>
                  <p className="text-xs text-gray-400 font-mono mt-0.5">{formatSize(previewFile.fileSize)} • {previewFile.fileType}</p>
                </div>
              </div>
              <div className="flex items-center gap-2 overflow-x-auto pb-1 sm:pb-0">
                {previewCategory === "audio" && previewBlobUrl && (
                  <button
                    onClick={() => {
                      setMiniPlayer({ file: previewFile, url: previewBlobUrl });
                      setMiniPlaying(true);
                      handleClosePreview();
                    }}
                    className="px-3 py-1.5 glass-clear hover:glass-frosted text-white border border-white/15 rounded-xl transition-all flex items-center gap-1.5 text-xs font-semibold shrink-0"
                    title="Minimize to Floating Mini Player (keep playing in Notes)"
                  >
                    <Minimize2 size={13} /> <span className="hidden sm:inline">Mini Player</span>
                  </button>
                )}
                {/* Smart Share Modal */}
                <button onClick={() => openShareModal([previewFile])} className="px-3 py-1.5 glass-clear hover:glass-frosted text-white border border-white/15 rounded-xl transition-all flex items-center gap-1.5 text-xs font-semibold shrink-0">
                  <Share2 size={13} /> <span className="hidden sm:inline">Share</span>
                </button>
                {/* OCR text extractor for images */}
                {previewCategory === "image" && (
                  <button onClick={() => handleScanText(previewFile)} disabled={ocrLoading} className="px-3 py-1.5 glass-clear hover:glass-frosted text-white border border-white/20 rounded-xl transition-all flex items-center gap-1.5 text-xs font-semibold shrink-0">
                    <ScanText size={13} /> <span className="hidden sm:inline">{ocrLoading ? "Scanning..." : "Scan Text"}</span>
                  </button>
                )}
                <button onClick={() => handleDownload(previewFile)} className="px-3.5 py-1.5 bg-white hover:bg-gray-200 text-black font-bold rounded-xl transition-all flex items-center gap-1.5 text-xs shadow-md shadow-white/10 shrink-0">
                  <Download size={13} /> Download
                </button>
              </div>
            </div>

            {/* Modal Body */}
            <div className="flex-1 w-full overflow-hidden relative flex items-center justify-center bg-black/60">
              {previewFile.isEncrypted ? (
                <div className="text-center p-8 max-w-md">
                  <Lock size={56} className="mx-auto mb-4 text-white" />
                  <h2 className="text-xl font-bold mb-2 text-white">Vault Encrypted File</h2>
                  <p className="text-gray-400 text-xs mb-5">This file was uploaded in Vault Mode. Download and use your pad password to decrypt it locally.</p>
                  <button onClick={() => handleDownload(previewFile)} className="px-6 py-2.5 bg-white hover:bg-gray-200 text-black font-bold text-xs rounded-xl shadow-lg shadow-white/10 transition-all">Download Encrypted File</button>
                </div>
              ) : !previewBlobUrl ? (
                <div className="flex flex-col items-center justify-center gap-4 p-6 sm:p-8 w-full max-w-lg animate-in fade-in duration-150">
                  <div className="w-full glass-frosted border border-white/15 rounded-3xl p-5 space-y-4">
                    <div className="flex items-center gap-3">
                      <div className="w-10 h-10 rounded-xl skeleton-shimmer shrink-0" />
                      <div className="space-y-2 flex-1">
                        <div className="h-3.5 rounded-md skeleton-shimmer w-2/3" />
                        <div className="h-2.5 rounded-md skeleton-shimmer w-1/3" />
                      </div>
                    </div>
                    <div className="h-44 rounded-2xl skeleton-shimmer w-full" />
                  </div>
                  <div className="text-center w-full">
                    <p className="font-bold text-base text-white mb-1">Loading Preview...</p>
                    <p className="text-xs font-mono text-gray-400 mb-3">{previewFile.fileName} ({formatSize(previewFile.fileSize)})</p>
                    <div className="w-full bg-white/10 rounded-full h-2 overflow-hidden border border-white/15 mb-2">
                      <div className="bg-white h-full transition-all duration-150 rounded-full shadow-[0_0_12px_rgba(255,255,255,0.7)]" style={{ width: `${Math.max(10, previewProgress)}%` }} />
                    </div>
                    <p className="text-[11px] font-mono text-gray-400">{previewProgress > 0 ? `${previewProgress}% loaded` : "Accessing secure storage..."}</p>
                  </div>
                </div>
              ) : previewCategory === "image" ? (
                <img src={previewBlobUrl} alt={previewFile.fileName} className="max-w-full max-h-full object-contain p-4 select-none" />
              ) : previewCategory === "audio" ? (
                <div className="p-4 w-full flex items-center justify-center">
                  <AudioPreviewPlayer
                    src={previewBlobUrl}
                    fileName={previewFile.fileName}
                    subtitle={`${previewFile.fileType} • ${formatSize(previewFile.fileSize)}`}
                  />
                </div>
              ) : previewCategory === "video" ? (
                <VideoPreviewPlayer src={previewBlobUrl} />
              ) : previewCategory === "pdf" ? (
                <iframe src={`${previewBlobUrl}#view=FitH`} className="w-full h-full border-none bg-white rounded-xl" />
              ) : previewCategory === "office" ? (
                pptxSlides && pptxSlides.length > 0 ? (
                  <div className="w-full h-full flex flex-col p-4 sm:p-8 max-w-4xl mx-auto overflow-hidden animate-in fade-in duration-200">
                    {/* Slide Navigation Header */}
                    <div className="flex items-center justify-between pb-3.5 border-b border-white/10 shrink-0 gap-2">
                      <div className="flex items-center gap-2">
                        <span className="px-3 py-1 rounded-full glass-clear text-xs font-mono text-white font-semibold border border-white/15">
                          Slide {currentSlideIndex + 1} of {pptxSlides.length}
                        </span>
                        <span className="text-xs text-gray-400 hidden sm:inline font-mono">
                          (Use ← → arrow keys to flip)
                        </span>
                      </div>
                      <div className="flex items-center gap-2">
                        <button
                          onClick={() => setCurrentSlideIndex((prev) => Math.max(0, prev - 1))}
                          disabled={currentSlideIndex === 0}
                          className="p-2 rounded-xl glass-clear hover:glass-frosted text-white border border-white/15 disabled:opacity-30 transition-all"
                          title="Previous Slide"
                        >
                          <ChevronLeft size={16} />
                        </button>
                        <button
                          onClick={() => setCurrentSlideIndex((prev) => Math.min(pptxSlides.length - 1, prev + 1))}
                          disabled={currentSlideIndex === pptxSlides.length - 1}
                          className="p-2 rounded-xl glass-clear hover:glass-frosted text-white border border-white/15 disabled:opacity-30 transition-all"
                          title="Next Slide"
                        >
                          <ChevronRight size={16} />
                        </button>
                      </div>
                    </div>

                    {/* Active 16:9 Slide Page Canvas */}
                    <div className="flex-1 w-full my-4 flex items-center justify-center overflow-hidden">
                      <div className="w-full max-h-full aspect-[16/9] rounded-2xl bg-white text-slate-900 border border-slate-200 shadow-2xl p-6 sm:p-10 flex flex-col justify-start overflow-y-auto relative animate-in fade-in duration-150">
                        <div className="flex items-center justify-between mb-4 pb-3 border-b border-slate-200 shrink-0">
                          <h2 className="text-lg sm:text-2xl font-extrabold text-slate-900 tracking-tight leading-snug">
                            {pptxSlides[currentSlideIndex].title}
                          </h2>
                          <span className="text-xs font-mono text-slate-400 font-bold shrink-0 ml-3">
                            {pptxSlides[currentSlideIndex].slideNumber} / {pptxSlides.length}
                          </span>
                        </div>

                        <div className={`flex-1 grid gap-5 ${pptxSlides[currentSlideIndex].images && pptxSlides[currentSlideIndex].images!.length > 0 ? "grid-cols-1 md:grid-cols-2 items-start" : "grid-cols-1"}`}>
                          {pptxSlides[currentSlideIndex].paragraphs.length > 0 ? (
                            <div className="space-y-3 mt-1">
                              {pptxSlides[currentSlideIndex].paragraphs.map((p, pIdx) => (
                                <div key={pIdx} className="flex items-start gap-2.5 text-xs sm:text-sm text-slate-700 leading-relaxed">
                                  <span className="w-1.5 h-1.5 rounded-full bg-slate-900 mt-2 shrink-0" />
                                  <span>{p}</span>
                                </div>
                              ))}
                            </div>
                          ) : !(pptxSlides[currentSlideIndex].images && pptxSlides[currentSlideIndex].images!.length > 0) ? (
                            <div className="flex-1 flex flex-col items-center justify-center text-slate-400 text-xs gap-2 py-8">
                              <FileText size={32} className="opacity-40" />
                              <p>(Title / Visual Slide)</p>
                            </div>
                          ) : null}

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

                    {/* Slide Dots / Quick Jump Strip */}
                    <div className="flex items-center justify-center gap-1.5 overflow-x-auto py-2 shrink-0 max-w-full">
                      {pptxSlides.map((slide, sIdx) => (
                        <button
                          key={sIdx}
                          onClick={() => setCurrentSlideIndex(sIdx)}
                          className={`h-2 rounded-full transition-all ${
                            currentSlideIndex === sIdx ? "w-8 bg-white" : "w-2 bg-white/25 hover:bg-white/50"
                          }`}
                          title={`Jump to Slide ${sIdx + 1}`}
                        />
                      ))}
                    </div>
                  </div>
                ) : docxParagraphs && docxParagraphs.length > 0 ? (
                  <div className="w-full h-full overflow-auto p-6 sm:p-10 bg-black/70">
                    <div className="max-w-3xl mx-auto glass-frosted border border-white/15 rounded-3xl p-6 sm:p-10 space-y-3.5">
                      {docxParagraphs.map((p, idx) => (
                        <p key={idx} className={`${idx === 0 ? "text-xl font-bold text-white pb-2 border-b border-white/10" : "text-sm text-gray-200 leading-relaxed"}`}>
                          {p}
                        </p>
                      ))}
                    </div>
                  </div>
                ) : tableRows && tableRows.length > 0 ? (
                  <div className="w-full h-full overflow-auto p-4 sm:p-6 bg-black/75">
                    <div className="rounded-2xl border border-white/15 overflow-auto max-h-full">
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
                  </div>
                ) : (
                  <div className="text-center p-8 max-w-md glass-frosted rounded-3xl border border-white/10 shadow-2xl flex flex-col items-center animate-in fade-in zoom-in-95 duration-200">
                    <div className="w-24 h-24 rounded-3xl glass-frosted border border-white/15 flex items-center justify-center shadow-2xl mb-4">
                      <FileText size={46} className="text-white" />
                    </div>
                    <h2 className="text-lg font-bold mb-1 text-white">{previewFile.fileName}</h2>
                    <div className="flex items-center gap-2 text-xs font-mono text-gray-400 mb-4">
                      <span>{formatSize(previewFile.fileSize)}</span>
                      <span className="px-2 py-0.5 glass-clear rounded-md text-amber-300 text-[10px] font-semibold uppercase tracking-wider">
                        {previewFile.fileName.toLowerCase().endsWith(".ppt") || previewFile.fileName.toLowerCase().endsWith(".pptx") ? "PowerPoint Presentation" : "Office Document"}
                      </span>
                    </div>
                    <p className="text-gray-400 text-xs mb-6 max-w-xs leading-relaxed">
                      PowerPoint presentations require native slide rendering software. You can download and open this deck directly in Microsoft PowerPoint, Keynote, or Google Slides.
                    </p>
                    <button 
                      onClick={() => handleDownload(previewFile)} 
                      disabled={downloadingFileId === previewFile.fileId}
                      className="w-full py-2.5 bg-white hover:bg-gray-200 text-black font-bold text-xs rounded-xl shadow-lg shadow-white/10 transition-all flex items-center justify-center gap-2"
                    >
                      {downloadingFileId === previewFile.fileId ? <Loader2 size={14} className="animate-spin" /> : <Download size={14} />}
                      Download & Open Presentation
                    </button>
                  </div>
                )
              ) : previewCategory === "text" ? (
                textPreviewContent !== null ? (
                  <div className="w-full h-full overflow-auto p-6 bg-black/80 relative">
                    <div className="flex justify-end mb-2 sticky top-0">
                      <button 
                        onClick={() => { navigator.clipboard.writeText(textPreviewContent); toast("Code copied!", "success"); }}
                        className="px-3 py-1 glass-clear hover:glass-frosted border border-white/10 rounded-lg text-xs font-mono text-white flex items-center gap-1.5"
                      >
                        <Copy size={12} /> Copy All
                      </button>
                    </div>
                    <pre className="text-xs font-mono text-gray-200 whitespace-pre-wrap break-words leading-relaxed">{textPreviewContent}</pre>
                  </div>
                ) : (
                  <div className="flex flex-col items-center justify-center gap-3 p-8">
                    <Loader2 size={32} className="text-white animate-spin" />
                    <p className="text-xs font-mono text-gray-400">Rendering text content...</p>
                  </div>
                )
              ) : (
                <div className="text-center p-8 max-w-md glass-frosted rounded-3xl border border-white/10 shadow-2xl flex flex-col items-center">
                  <div className="p-4 rounded-2xl glass-clear text-white mb-4 border border-white/10">
                    {getFileIcon(previewFile.fileType)}
                  </div>
                  <h2 className="text-lg font-bold mb-1 text-white">{previewFile.fileName}</h2>
                  <div className="flex items-center gap-2 text-xs font-mono text-gray-400 mb-5">
                    <span>{formatSize(previewFile.fileSize)}</span>
                    {previewFile.chunkCount && (
                      <span className="px-2 py-0.5 glass-clear rounded-md text-white text-[10px]">
                        {previewFile.chunkCount} chunks
                      </span>
                    )}
                  </div>
                  <p className="text-gray-400 text-xs mb-6 max-w-xs leading-relaxed">
                    This file format is ready for instant download or sharing via secure one-time link.
                  </p>
                  <button 
                    onClick={() => handleDownload(previewFile)} 
                    disabled={downloadingFileId === previewFile.fileId}
                    className="w-full py-2.5 bg-white hover:bg-gray-200 text-black font-bold text-xs rounded-xl shadow-lg shadow-white/10 transition-all flex items-center justify-center gap-2"
                  >
                    {downloadingFileId === previewFile.fileId ? <Loader2 size={14} className="animate-spin" /> : <Download size={14} />}
                    Download File Now
                  </button>
                </div>
              )}
            </div>
          </div>
        </div>
      )}

      {/* OCR Result Modal */}
      {ocrResultText !== null && (
        <div className="fixed inset-0 z-[100] bg-black/80 backdrop-blur-xl flex flex-col items-center justify-center p-0 sm:p-8 animate-in fade-in duration-150">
          <div className="w-full max-w-4xl h-full sm:max-h-[90vh] glass-frosted/95 backdrop-blur-3xl border border-white/15 sm:rounded-3xl shadow-2xl flex flex-col overflow-hidden">
            <div className="p-4 sm:p-5 border-b border-white/10 flex items-center justify-between shrink-0 bg-transparent">
              <div className="flex items-center gap-3">
                <button onClick={() => setOcrResultText(null)} className="p-2 -ml-2 rounded-full glass-clear hover:glass-frosted transition-colors flex items-center gap-1 font-semibold text-foreground text-xs">
                  <ChevronLeft size={20} /> <span className="hidden sm:inline">Back</span>
                </button>
                <ScanText className="text-white hidden sm:block" size={20} />
                <h2 className="text-base font-bold text-white">Extracted Text Preview</h2>
              </div>
              <button onClick={() => { navigator.clipboard.writeText(ocrResultText); toast("Text copied!", "success"); }} className="px-4 py-1.5 bg-white hover:bg-gray-200 text-black font-bold text-xs rounded-xl transition-all shadow-md flex items-center gap-1.5">
                <Copy size={13} /> Copy Text
              </button>
            </div>
            <div className="flex-1 p-5 overflow-y-auto bg-black/40">
              <textarea value={ocrResultText} readOnly className="w-full h-full min-h-[380px] p-4 bg-transparent border-none outline-none resize-none text-sm leading-relaxed font-mono text-gray-200" />
            </div>
          </div>
        </div>
      )}

      {/* Smart Share Modal (2 Compact Bars Above + Live Thermal Receipt Below) */}
      {shareTarget && generatedShareUrl && (
        <div
          onClick={() => setShareTarget(null)}
          className="fixed inset-0 z-[110] bg-black/75 backdrop-blur-xl flex items-center justify-center p-4 animate-in fade-in duration-150 overflow-y-auto"
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-md sm:max-w-lg flex flex-col items-center gap-2.5 relative animate-in zoom-in-95 duration-150 text-white my-auto"
          >
            {/* Bar 1: Expiry + View Limit Pills + Close */}
            <div className="w-full flex items-center gap-2">
              <div className="flex-1 flex flex-wrap items-center justify-between gap-1.5 bg-white/10 backdrop-blur-md border border-white/15 rounded-2xl p-1.5">
                <div className="flex items-center gap-0.5">
                  {(["10m", "1h", "24h", "7d", "never"] as const).map((opt) => (
                    <button
                      key={opt}
                      type="button"
                      onClick={() => {
                        setShareExpiry(opt);
                        updateLiveShareOption(opt, shareMaxViews, sharePasscode);
                      }}
                      className={`px-2 py-1 rounded-xl text-[11px] font-bold transition-all ${
                        shareExpiry === opt
                          ? "bg-white text-black shadow-sm"
                          : "text-gray-300 hover:text-white"
                      }`}
                      title={`Expire: ${opt}`}
                    >
                      {opt === "never" ? "∞" : opt}
                    </button>
                  ))}
                </div>
                <span className="h-4 w-px bg-white/15 hidden sm:block" />
                <div className="flex items-center gap-0.5">
                  {[
                    { label: "1x", value: 1 },
                    { label: "5x", value: 5 },
                    { label: "10x", value: 10 },
                    { label: "∞", value: null },
                  ].map((opt) => (
                    <button
                      key={String(opt.value)}
                      type="button"
                      onClick={() => {
                        setShareMaxViews(opt.value);
                        updateLiveShareOption(shareExpiry, opt.value, sharePasscode);
                      }}
                      className={`px-2 py-1 rounded-xl text-[11px] font-bold transition-all ${
                        shareMaxViews === opt.value
                          ? "bg-white text-black shadow-sm"
                          : "text-gray-300 hover:text-white"
                      }`}
                      title={opt.value === null ? "Unlimited views" : `${opt.value} view(s)`}
                    >
                      {opt.label}
                    </button>
                  ))}
                </div>
              </div>
              <button
                onClick={() => setShareTarget(null)}
                className="p-2.5 rounded-full bg-white/10 hover:bg-white/20 transition-colors text-gray-300 hover:text-white border border-white/15 shrink-0"
                title="Close (Esc)"
              >
                <X size={18} />
              </button>
            </div>

            {/* Bar 2: Optional Passcode + Live Share URL + Copy / Native Share */}
            <div className="w-full flex items-center gap-2">
              <div className="relative w-28 sm:w-32 shrink-0">
                <Lock size={12} className="absolute left-3 top-1/2 -translate-y-1/2 text-gray-400" />
                <input
                  type="password"
                  value={sharePasscode}
                  onChange={(e) => setSharePasscode(e.target.value)}
                  onBlur={() => updateLiveShareOption(shareExpiry, shareMaxViews, sharePasscode)}
                  onKeyDown={(e) => {
                    if (e.key === "Enter") {
                      e.preventDefault();
                      updateLiveShareOption(shareExpiry, shareMaxViews, sharePasscode);
                      toast("Passcode applied to link!", "success");
                    }
                  }}
                  placeholder="Passcode"
                  className="w-full bg-white/10 backdrop-blur-md border border-white/20 rounded-2xl py-2.5 pl-8 pr-2.5 text-xs text-white placeholder:text-gray-400 outline-none focus:border-white/40"
                />
              </div>
              <div className="flex-1 relative min-w-0">
                <input
                  readOnly
                  value={generatedShareUrl}
                  className="w-full bg-white/10 backdrop-blur-md border border-white/20 rounded-2xl py-2.5 px-3.5 text-xs font-mono text-white outline-none pr-11"
                />
                <button
                  onClick={() => {
                    navigator.clipboard.writeText(generatedShareUrl);
                    toast("Copied share link!", "success");
                  }}
                  className="absolute right-1.5 top-1/2 -translate-y-1/2 p-1.5 rounded-xl bg-white text-black hover:bg-gray-200 transition-all shadow-md active:scale-95 flex items-center justify-center"
                  title="Copy Share URL"
                >
                  <Copy size={14} />
                </button>
              </div>
              {canNativeShare && (
                <button
                  onClick={() =>
                    handleNativeShare(
                      generatedShareUrl,
                      shareTarget.length > 1 ? `${shareTarget.length} files` : shareTarget[0].fileName
                    )
                  }
                  className="p-2.5 rounded-2xl bg-white/10 hover:bg-white/20 border border-white/15 text-white shrink-0 transition-all"
                  title="Share via App..."
                >
                  <Share2 size={16} />
                </button>
              )}
            </div>

            {/* Full-Width Live Thermal Receipt */}
            <ThermalReceipt
              title="*** PADX SHARE ***"
              subtitle={shareTarget.length > 1 ? `${shareTarget.length} Files Bundle` : shareTarget[0].fileName}
              meta={shareTarget.length === 1 ? formatSize(shareTarget[0].fileSize) : undefined}
              statusLabel="RULES:"
              statusValue={`${shareMaxViews === null ? "∞" : `${shareMaxViews}X`} • ${
                shareExpiry === "never" ? "NO EXP" : shareExpiry.toUpperCase()
              }${sharePasscode.trim() ? " • LOCKED" : ""}`}
              qrValue={generatedShareUrl}
              qrSize={220}
              scanInstruction="POINT CAMERA TO OPEN"
              printKey={sharePrintKey}
            />
          </div>
        </div>
      )}

      {/* Active Links & Revoke Manager Modal */}
      {showLinksManager && (
        <div className="fixed inset-0 z-[110] bg-slate-900/40 dark:bg-black/80 backdrop-blur-xl flex items-center justify-center p-4 animate-in fade-in duration-150">
          <div className="w-full max-w-2xl max-h-[85vh] glass-frosted rounded-3xl shadow-2xl flex flex-col overflow-hidden animate-in zoom-in-95 duration-150">
            <div className="p-5 border-b border-slate-200 dark:border-white/10 flex items-center justify-between">
              <div className="flex items-center gap-2.5">
                <Link2 size={18} className="text-slate-900 dark:text-white" />
                <h3 className="text-base font-bold text-slate-900 dark:text-white">Active Share Links</h3>
              </div>
              <div className="flex items-center gap-1.5">
                <kbd className="hidden sm:inline-block px-1.5 py-0.5 text-[10px] font-mono rounded-md bg-slate-200 dark:bg-white/10 text-slate-600 dark:text-gray-400 border border-slate-300 dark:border-white/15">Esc</kbd>
                <button
                  onClick={() => setShowLinksManager(false)}
                  className="p-1.5 rounded-full glass-clear hover:glass-frosted text-slate-500 hover:text-slate-900 dark:text-gray-400 dark:hover:text-white transition-colors"
                >
                  <X size={18} />
                </button>
              </div>
            </div>

            <div className="flex-1 overflow-y-auto p-4 space-y-2.5">
              {sharedLinks.length === 0 ? (
                <div className="text-center py-12 text-slate-500 dark:text-gray-400 text-xs">
                  No shared links created for this pad yet. Click the Share icon on any file to create one.
                </div>
              ) : (
                sharedLinks.map((link) => {
                  const isExpired = link.expiresAt ? new Date(link.expiresAt).getTime() < Date.now() : false;
                  const effectiveMax = link.maxViews !== undefined ? link.maxViews : 1;
                  const usedViews = link.views ?? (link.used ? 1 : 0);
                  const isMaxed = effectiveMax !== null && usedViews >= effectiveMax;
                  const isInactive = link.revoked || isExpired || isMaxed;
                  const fullUrl = typeof window !== "undefined" ? `${window.location.origin}/file/${link.id}` : `/file/${link.id}`;

                  return (
                    <div
                      key={link.id}
                      className={`p-3.5 rounded-2xl border flex flex-col sm:flex-row sm:items-center justify-between gap-3 ${
                        isInactive
                          ? "glass-clear border-slate-200 dark:border-white/5 opacity-60"
                          : "glass-clear border-slate-300 dark:border-white/15"
                      }`}
                    >
                      <div className="min-w-0 flex-1">
                        <div className="flex items-center gap-2">
                          <span className="text-xs font-bold text-slate-900 dark:text-white truncate">
                            {link.fileName || "Shared File"}
                          </span>
                          {link.passcodeHash && <Lock size={11} className="text-slate-600 dark:text-white/70 shrink-0" />}
                          {link.revoked ? (
                            <span className="px-1.5 py-0.5 rounded bg-red-500/20 text-red-600 dark:text-red-400 text-[10px] font-bold">
                              Revoked
                            </span>
                          ) : isExpired ? (
                            <span className="px-1.5 py-0.5 rounded bg-slate-200 dark:bg-white/10 text-slate-600 dark:text-gray-400 text-[10px] font-bold">
                              Expired
                            </span>
                          ) : isMaxed ? (
                            <span className="px-1.5 py-0.5 rounded bg-slate-200 dark:bg-white/10 text-slate-600 dark:text-gray-400 text-[10px] font-bold">
                              Limit Reached
                            </span>
                          ) : (
                            <span className="px-1.5 py-0.5 rounded bg-slate-900/10 dark:bg-white/15 text-slate-900 dark:text-white text-[10px] font-bold">
                              Active
                            </span>
                          )}
                        </div>
                        <div className="flex flex-wrap items-center gap-2 text-[11px] font-mono text-slate-600 dark:text-gray-400 mt-1">
                          <span>
                            {usedViews}/{effectiveMax === null ? "∞" : effectiveMax} views
                          </span>
                          <span>•</span>
                          <span>
                            {link.expiresAt
                              ? isExpired
                                ? "Expired"
                                : `Expires in ${formatDistanceToNow(new Date(link.expiresAt))}`
                              : "No expiry"}
                          </span>
                        </div>
                      </div>

                      <div className="flex items-center gap-1.5 shrink-0">
                        {!isInactive && (
                          <>
                            <button
                              onClick={() => {
                                navigator.clipboard.writeText(fullUrl);
                                toast("Link copied!", "success");
                              }}
                              className="px-2.5 py-1.5 rounded-xl glass-frosted border border-slate-300 dark:border-white/15 text-xs font-semibold text-slate-900 dark:text-white flex items-center gap-1"
                            >
                              <Copy size={12} /> Copy
                            </button>
                            <button
                              onClick={() => handleRevokeLink(link)}
                              className="px-2.5 py-1.5 rounded-xl bg-red-500/15 hover:bg-red-500/25 text-red-600 dark:text-red-400 border border-red-500/20 text-xs font-semibold flex items-center gap-1"
                            >
                              <Ban size={12} /> Revoke
                            </button>
                          </>
                        )}
                        <button
                          onClick={() => handleDeleteLink(link.id)}
                          className="p-1.5 rounded-xl glass-clear hover:bg-red-500/20 text-slate-500 dark:text-gray-400 hover:text-red-600 dark:hover:text-red-400 border border-slate-300 dark:border-white/10"
                          title="Remove from list"
                        >
                          <Trash size={12} />
                        </button>
                      </div>
                    </div>
                  );
                })
              )}
            </div>
          </div>
        </div>
      )}

      {/* Recently Deleted Bin (24h per pad) */}
      {showTrashBin && (
        <div className="fixed inset-0 z-[110] bg-slate-900/40 dark:bg-black/80 backdrop-blur-xl flex items-center justify-center p-4 animate-in fade-in duration-150">
          <div className="w-full max-w-2xl max-h-[85vh] glass-frosted rounded-3xl shadow-2xl flex flex-col overflow-hidden animate-in zoom-in-95 duration-150">
            <div className="p-5 border-b border-slate-200 dark:border-white/10 flex items-center justify-between gap-3">
              <div className="flex items-center gap-2.5">
                <Trash size={18} className="text-slate-900 dark:text-white" />
                <div>
                  <h3 className="text-base font-bold text-slate-900 dark:text-white">Recently Deleted</h3>
                  <p className="text-[11px] text-slate-600 dark:text-gray-400">Files in this pad&apos;s bin are kept for 24 hours before permanent deletion.</p>
                </div>
              </div>
              <div className="flex items-center gap-2">
                {trashedFiles.length > 0 && (
                  <button
                    onClick={emptyTrashBin}
                    className="px-3 py-1.5 rounded-xl bg-red-500/15 hover:bg-red-500/25 text-red-600 dark:text-red-400 border border-red-500/20 text-xs font-semibold"
                  >
                    Empty Bin
                  </button>
                )}
                <kbd className="hidden sm:inline-block px-1.5 py-0.5 text-[10px] font-mono rounded-md bg-slate-200 dark:bg-white/10 text-slate-600 dark:text-gray-400 border border-slate-300 dark:border-white/15">Esc</kbd>
                <button
                  onClick={() => setShowTrashBin(false)}
                  className="p-1.5 rounded-full glass-clear hover:glass-frosted text-slate-500 hover:text-slate-900 dark:text-gray-400 dark:hover:text-white transition-colors"
                >
                  <X size={18} />
                </button>
              </div>
            </div>

            <div className="flex-1 overflow-y-auto p-4 space-y-2.5">
              {trashedFiles.length === 0 ? (
                <div className="text-center py-12 text-slate-500 dark:text-gray-400 text-xs">
                  Recently Deleted is empty for this pad.
                </div>
              ) : (
                trashedFiles.map((f) => {
                  const deletedTime = new Date(f.deletedAt!).getTime();
                  const expiresInMs = Math.max(0, deletedTime + TRASH_RETENTION_MS - Date.now());
                  const hoursLeft = Math.ceil(expiresInMs / (60 * 60 * 1000));
                  return (
                    <div
                      key={f.fileId}
                      className="p-3.5 rounded-2xl glass-clear border border-slate-300 dark:border-white/15 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
                    >
                      <div className="min-w-0 flex-1">
                        <p className="text-xs font-bold text-slate-900 dark:text-white truncate">{f.fileName}</p>
                        <p className="text-[11px] font-mono text-slate-600 dark:text-gray-400 mt-0.5">
                          {formatSize(f.fileSize)} • Auto-deletes in ~{hoursLeft}h
                        </p>
                      </div>
                      <div className="flex items-center gap-1.5 shrink-0">
                        <button
                          onClick={() => restoreFile(f)}
                          className="px-3 py-1.5 rounded-xl bg-slate-900 text-white hover:bg-slate-800 dark:bg-white dark:text-black dark:hover:bg-gray-200 text-xs font-bold flex items-center gap-1.5"
                        >
                          <RotateCcw size={12} /> Restore
                        </button>
                        <button
                          onClick={async () => {
                            const ok = await confirm({ title: "Delete Forever", message: `Permanently delete "${f.fileName}"?` });
                            if (ok) await permanentlyDeleteFile(f);
                          }}
                          className="p-1.5 rounded-xl bg-red-500/15 hover:bg-red-500/25 text-red-600 dark:text-red-400 border border-red-500/20"
                          title="Delete Forever"
                        >
                          <Trash size={13} />
                        </button>
                      </div>
                    </div>
                  );
                })
              )}
            </div>
          </div>
        </div>
      )}

      {/* P2P Direct File Beam Modal (Unlimited File Size) */}
      {beamSession && (
        <div className="fixed inset-0 z-[115] bg-black/75 backdrop-blur-xl flex items-center justify-center p-4 animate-in fade-in duration-150 overflow-y-auto">
          <div className="w-full max-w-md sm:max-w-lg flex flex-col items-center gap-3 relative animate-in zoom-in-95 duration-150 text-white my-auto">
            {/* Row 1: Beam Code + Status + Close Button */}
            <div className="w-full flex items-center gap-2">
              <div className="flex-1 flex items-center justify-between gap-2 bg-white/10 backdrop-blur-md border border-white/15 rounded-2xl px-3.5 py-2">
                <div className="flex items-center gap-2 min-w-0">
                  <Radio size={14} className={beamSession.status === "streaming" ? "animate-pulse text-emerald-400 shrink-0" : "text-gray-300 shrink-0"} />
                  <span className="text-[10px] uppercase tracking-wider font-bold text-gray-300 shrink-0">CODE</span>
                  <span className="text-base sm:text-lg font-mono font-black tracking-[0.22em] text-white truncate">
                    {beamSession.id}
                  </span>
                </div>
                <button
                  onClick={() => {
                    navigator.clipboard.writeText(beamSession.id);
                    toast(`Copied code "${beamSession.id}"!`, "success");
                  }}
                  className="p-1.5 rounded-xl bg-white text-black hover:bg-gray-200 transition-all shrink-0 flex items-center justify-center shadow-md active:scale-95"
                  title="Copy Drop Code"
                >
                  <Copy size={14} />
                </button>
              </div>
              {beamSession.status === "streaming" && (
                <button
                  onClick={toggleDropPause}
                  className="p-2.5 rounded-full bg-white/10 hover:bg-white/20 transition-colors text-gray-300 hover:text-white border border-white/15 shrink-0"
                  title={dropPaused ? "Resume Transfer" : "Pause Transfer"}
                >
                  {dropPaused ? <Play size={16} /> : <Pause size={16} />}
                </button>
              )}
              <button
                onClick={stopP2PBeam}
                className="p-2.5 rounded-full bg-white/10 hover:bg-white/20 transition-colors text-gray-300 hover:text-white border border-white/15 shrink-0"
                title="Close & Cancel Drop"
              >
                <X size={18} />
              </button>
            </div>

            {/* Row 2: Drop URL Copy Bar */}
            <div className="w-full relative">
              <input
                readOnly
                value={beamSession.url}
                className="w-full bg-white/10 backdrop-blur-md border border-white/20 rounded-2xl py-2.5 px-4 text-xs font-mono text-white outline-none pr-12"
              />
              <button
                onClick={() => {
                  navigator.clipboard.writeText(beamSession.url);
                  toast("Drop link copied!", "success");
                }}
                className="absolute right-1.5 top-1/2 -translate-y-1/2 p-1.5 rounded-xl bg-white text-black hover:bg-gray-200 transition-all shrink-0 flex items-center justify-center shadow-md active:scale-95"
                title="Copy Drop URL"
              >
                <Copy size={14} />
              </button>
            </div>

            {/* Full-Width Max Thermal Receipt */}
            <ThermalReceipt
              title="*** PADX DROP ***"
              subtitle={beamSession.file.name}
              meta={`${formatSize(beamSession.file.size)} • CODE: ${beamSession.id}${
                dropNetDiag ? ` • ${dropNetDiag.connectionType}${dropNetDiag.rttMs !== null ? ` (${dropNetDiag.rttMs}ms)` : ""}` : ""
              }`}
              statusLabel={beamPin.trim() ? "SECURITY:" : undefined}
              statusValue={beamPin.trim() ? "PIN LOCKED" : undefined}
              qrValue={beamSession.url}
              qrSize={220}
              scanInstruction="POINT CAMERA TO RECEIVE"
              showLoaderOverlay={beamSession.status === "streaming" && beamSession.progress < 100}
              progress={{
                percent: beamSession.progress,
                label:
                  beamSession.status === "waiting"
                    ? "Waiting for receiver to open link or scan QR..."
                    : dropPaused
                      ? `Paused at ${beamSession.progress}%`
                      : beamSession.status === "streaming"
                        ? `Streaming direct: ${beamSession.progress}%`
                        : beamSession.status === "completed"
                          ? "Transfer complete!"
                          : "P2P connection error.",
              }}
            />
          </div>
        </div>
      )}

      <P2PReceiveModal
        isOpen={showReceiveBeam}
        onClose={() => setShowReceiveBeam(false)}
        onSaveToPad={(file) => {
          setShowReceiveBeam(false);
          bypassP2PRef.current = true;
          onDrop([file]);
          setTimeout(() => {
            bypassP2PRef.current = false;
          }, 50);
          toast(`Saving "${file.name}" to #${slug}...`, "info");
        }}
      />

      {/* Floating Mini Audio Player (persists across Notes & Files) */}
      {miniPlayer && (
        <div className="fixed bottom-20 sm:bottom-6 right-4 z-[95] w-72 sm:w-80 glass-frosted border border-slate-300 dark:border-white/25 rounded-2xl p-3 shadow-2xl flex items-center gap-3 animate-in slide-in-from-bottom-4 duration-200">
          <audio
            ref={miniAudioRef}
            src={miniPlayer.url}
            autoPlay
            onPlay={() => setMiniPlaying(true)}
            onPause={() => setMiniPlaying(false)}
            onEnded={() => setMiniPlaying(false)}
            className="hidden"
          />
          <button
            onClick={() => {
              const el = miniAudioRef.current;
              if (!el) return;
              if (el.paused) el.play().catch(() => {});
              else el.pause();
            }}
            className="w-9 h-9 rounded-xl bg-slate-900 text-white dark:bg-white dark:text-black flex items-center justify-center shrink-0 shadow-md hover:opacity-90"
            title={miniPlaying ? "Pause" : "Play"}
          >
            {miniPlaying ? <Pause size={15} /> : <Play size={15} />}
          </button>
          <div className="min-w-0 flex-1">
            <p className="text-xs font-bold text-foreground truncate">{miniPlayer.file.fileName}</p>
            <p className="text-[10px] font-mono text-slate-500 dark:text-gray-400">
              {miniPlaying ? "Playing in background" : "Paused"}
            </p>
          </div>
          <button
            onClick={() => {
              miniAudioRef.current?.pause();
              setMiniPlayer(null);
            }}
            className="p-1.5 rounded-lg glass-clear hover:glass-frosted text-slate-500 hover:text-foreground shrink-0"
            title="Close Mini Player"
          >
            <X size={14} />
          </button>
        </div>
      )}

      {/* Live Camera Capture Modal */}
      {showWebcam && (
        <div className="fixed inset-0 z-[120] bg-slate-900/40 dark:bg-black/80 backdrop-blur-xl flex items-center justify-center p-4 animate-in fade-in duration-150">
          <div className="w-full max-w-lg glass-frosted rounded-3xl p-5 shadow-2xl flex flex-col gap-4 animate-in zoom-in-95 duration-150">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2">
                <Camera size={18} className="text-foreground" />
                <h3 className="text-base font-bold text-foreground">Take Photo</h3>
              </div>
              <button
                onClick={closeWebcamModal}
                className="p-1.5 rounded-full glass-clear hover:glass-frosted text-slate-500 hover:text-foreground"
              >
                <X size={18} />
              </button>
            </div>
            <div className="w-full aspect-video rounded-2xl overflow-hidden bg-black border border-slate-300 dark:border-white/15">
              <video ref={webcamVideoRef} autoPlay playsInline muted className="w-full h-full object-cover" />
            </div>
            <div className="flex gap-2">
              <button
                onClick={() => {
                  closeWebcamModal();
                  cameraInputRef.current?.click();
                }}
                className="px-4 py-2.5 rounded-xl glass-clear border border-slate-300 dark:border-white/15 text-xs font-semibold text-foreground"
              >
                Choose File Instead
              </button>
              <button
                onClick={captureWebcamPhoto}
                className="flex-1 py-2.5 rounded-xl bg-slate-900 text-white dark:bg-white dark:text-black font-bold text-xs flex items-center justify-center gap-2 hover:opacity-90"
              >
                <Camera size={14} /> Snap &amp; Upload
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
