"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import {
  collection,
  getDocs,
  doc,
  deleteDoc,
  getDoc,
  setDoc,
  query,
  where,
} from "firebase/firestore";
import { db } from "@/lib/firebase";
import { Lock, Shield, Unlock, Trash, Clock, ExternalLink, Settings, Home, Search, FileText, Eye, EyeOff, Flame, Link as LinkIcon, RefreshCw, Ghost, Database, Archive, File as FileIcon, Image as ImageIcon, Download, Activity, AlertTriangle, Check, Folder, MoreVertical, ArrowLeft, Plus, Pencil, Radio, Copy, X } from "lucide-react";
import { usePrompt } from "@/hooks/usePrompt";
import { ToastProvider, useToast } from "@/hooks/useToast";
import dynamic from "next/dynamic";

const VersionHistory = dynamic(() => import("@/components/VersionHistory"), { ssr: false });
import PromptModal from "@/components/ui/PromptModal";
import ErrorBoundary from "@/components/ErrorBoundary";
import AdminPadDetails from "@/components/admin/AdminPadDetails";
import AdvancedGlobalTools from "@/components/admin/AdvancedGlobalTools";
import AdminHeartbeat from "@/components/admin/AdminHeartbeat";
import ThemeToggle from "@/components/ThemeToggle";
import AntigravityParticles from "@/components/ui/AntigravityParticles";

const StatCard = ({ icon: Icon, title, count, color, onClick, active }: { icon: any, title: string, count: string | number, color: string, onClick?: () => void, active?: boolean }) => (
  <div 
    onClick={onClick}
    className={`bg-white/85 dark:bg-zinc-900/82 backdrop-blur-2xl border ${active ? 'border-emerald-500/60 ring-2 ring-emerald-500/25 shadow-xl' : 'border-slate-900/10 dark:border-white/12 shadow-lg'} rounded-3xl p-6 hover:shadow-xl transition-all duration-300 hover:-translate-y-1 group relative overflow-hidden ${onClick ? 'cursor-pointer' : ''}`}
  >
    <div className={`flex items-center gap-3 mb-3`}>
      <div className={`w-9 h-9 rounded-2xl bg-slate-900/6 dark:bg-white/10 flex items-center justify-center text-${color}-500 dark:text-${color}-400`}>
        <Icon size={18} strokeWidth={1.75} />
      </div>
      <h3 className="font-bold tracking-wider text-xs uppercase text-slate-500 dark:text-zinc-400">{title}</h3>
    </div>
    <p className="text-3xl font-extrabold text-foreground tracking-tight">{count}</p>
  </div>
);

const getFileIcon = (type: string) => {
  const ft = String(type || "");
  if (ft.startsWith("image/")) return <ImageIcon size={20} />;
  if (ft === "application/pdf") return <FileText size={20} />;
  if (ft.includes("zip") || ft.includes("tar") || ft.includes("rar")) return <Archive size={20} />;
  return <FileIcon size={20} />;
};

type PadData = {
  name: string;
  locked: boolean;
  selfDelete: boolean;
  deleteAt?: string;
  isTrashed?: boolean;
  ghostMode?: boolean;
  shadowMode?: boolean;
  timeLocked?: boolean;
  totalOpens?: number;
  lastOpened?: string;
  burnAfterRead?: boolean;
  readOnly?: boolean;
  versionCount?: number;
};

export default function AdminPage() {
  const router = useRouter();
  const [pads, setPads] = useState<PadData[]>([]);
  const [stats, setStats] = useState({
    total: 0,
    locked: 0,
    selfDelete: 0,
    ghost: 0,
    shadow: 0,
    timeLocked: 0,
    trash: 0,
  });
  const [fileStats, setFileStats] = useState({
    totalFiles: 0,
    storageUsed: 0,
    pdfs: 0,
    images: 0,
    documents: 0,
    archives: 0,
  });
  const [allFiles, setAllFiles] = useState<any[]>([]);
  const [p2pDocs, setP2pDocs] = useState<{ id: string; kind: "drop" | "room" | "connect"; label: string; createdAt?: string }[]>([]);
  const [fileFilter, setFileFilter] = useState<"all" | "pdfs" | "images" | "documents" | "archives">("all");
  const [fileSearch, setFileSearch] = useState("");
  const [refreshing, setRefreshing] = useState(false);
  const [search, setSearch] = useState("");
  const [showTrash, setShowTrash] = useState(false);
  const [auth, setAuth] = useState(false);
  const [authChecked, setAuthChecked] = useState(false);
  const [adminPwdInput, setAdminPwdInput] = useState("");
  const [adminLoginError, setAdminLoginError] = useState<string | null>(null);
  const [adminLoggingIn, setAdminLoggingIn] = useState(false);
  const [historyPad, setHistoryPad] = useState<string | null>(null);
  const [isDark, setIsDark] = useState(true);
  const [adminTab, setAdminTab] = useState<"landing" | "dashboard" | "pads" | "snapshots" | "p2p">("landing");
  const [selectedAdminPad, setSelectedAdminPad] = useState<PadData | null>(null);
  const [previewPad, setPreviewPad] = useState<{ name: string; content: string; loading: boolean } | null>(null);
  const [showAdvancedTools, setShowAdvancedTools] = useState(false);
  const [selectedPads, setSelectedPads] = useState<string[]>([]);
  const [filterMode, setFilterMode] = useState<"all" | "locked" | "ghost" | "shadow" | "burn" | "online">("all");
  const [sortMode, setSortMode] = useState<"recent" | "opens" | "name">("recent");
  
  const { prompt, confirm, alert: promptAlert, isOpen, config, handleClose } = usePrompt();
  const { toast } = useToast();

  useEffect(() => {
    const syncDark = () => setIsDark(document.documentElement.classList.contains("dark"));
    syncDark();
    const obs = new MutationObserver(syncDark);
    obs.observe(document.documentElement, { attributes: true, attributeFilter: ["class"] });
    return () => obs.disconnect();
  }, []);

  const loadPads = async () => {
    setRefreshing(true);
    try {
      const [snapshot, filesSnap, settingsAllSnap] = await Promise.all([
        getDocs(collection(db, "notes")),
        getDocs(collection(db, "files")),
        getDocs(collection(db, "padSettings")).catch(() => null),
      ]);

      let tf = 0, su = 0, pf = 0, im = 0, dc = 0, ar = 0;
      const fileList: any[] = [];
      const p2pList: { id: string; kind: "drop" | "room" | "connect"; label: string; createdAt?: string }[] = [];
      const settingsMap = new Map<string, any>();
      if (settingsAllSnap) {
        settingsAllSnap.forEach((sDoc) => {
          if (!sDoc.id.startsWith("drop_device_") && !sDoc.id.startsWith("drop_pair_")) {
            settingsMap.set(sDoc.id, sDoc.data() || {});
          }
        });
      }
      const notesMap = new Map<string, any>();
      snapshot.forEach((nDoc) => {
        notesMap.set(nDoc.id, nDoc.data() || {});
      });

      filesSnap.forEach((dSnap) => {
        const d = dSnap.data() || {};
        if (dSnap.id.startsWith("beam_")) {
          p2pList.push({
            id: dSnap.id,
            kind: "drop",
            label: d.fileName || dSnap.id.replace(/^beam_/, "Drop "),
            createdAt: d.createdAt,
          });
          return;
        }
        if (dSnap.id.startsWith("drop_room_")) {
          p2pList.push({
            id: dSnap.id,
            kind: "room",
            label: `Room #${dSnap.id.replace(/^drop_room_/, "")}`,
            createdAt: d.createdAt,
          });
          return;
        }
        if (dSnap.id.startsWith("connect_") || !d.fileName) {
          if (dSnap.id.startsWith("connect_")) {
            p2pList.push({
              id: dSnap.id,
              kind: "connect",
              label: dSnap.id,
              createdAt: d.createdAt,
            });
          }
          return;
        }

        const ft = String(d.fileType || "application/octet-stream");
        tf++;
        su += Number(d.fileSize || 0);
        if (ft.startsWith("image/")) im++;
        else if (ft === "application/pdf") pf++;
        else if (ft.includes("word") || ft.includes("text") || ft.includes("presentation") || ft.includes("excel")) dc++;
        else if (ft.includes("zip") || ft.includes("tar") || ft.includes("rar")) ar++;
        fileList.push({ ...d, fileType: ft, fileId: dSnap.id });
      });

      setP2pDocs(p2pList);
      setFileStats({ totalFiles: tf, storageUsed: su, pdfs: pf, images: im, documents: dc, archives: ar });
      setAllFiles(fileList.sort((a, b) => new Date(b.uploadedAt || 0).getTime() - new Date(a.uploadedAt || 0).getTime()));

      const getIsoString = (val: any) => {
        if (!val) return "";
        if (typeof val === "string") return val;
        if (val.toDate) return val.toDate().toISOString();
        if (val instanceof Date) return val.toISOString();
        return "";
      };

      const padNames = Array.from(
        new Set([
          ...Array.from(notesMap.keys()),
          ...Array.from(settingsMap.keys()),
          ...fileList.map((f) => f.padId).filter((id) => id && id !== "__beam__"),
        ])
      );

      const padList = await Promise.all(
        padNames.map(async (padName) => {
          const noteData = notesMap.get(padName) || {};
          const settings = settingsMap.get(padName) || {};
          const snapsSnap = await getDocs(collection(db, "padVersions", padName, "snapshots")).catch(() => null);
          const versionCount = snapsSnap ? snapsSnap.size : (noteData.history?.length || 0);

          return {
            name: padName,
            locked: settings.locked || false,
            selfDelete: settings.selfDelete || false,
            deleteAt: settings.deleteAt || "",
            isTrashed: settings.isTrashed || false,
            ghostMode: settings.ghostMode || false,
            shadowMode: settings.shadowMode || false,
            timeLocked: settings.timeLocked || false,
            totalOpens: settings.totalOpens || 0,
            lastOpened: settings.lastOpened || "",
            burnAfterRead: settings.burnAfterRead || false,
            readOnly: settings.readOnly || false,
            createdAt: getIsoString(noteData.createdAt) || getIsoString(settings.createdAt) || "",
            updatedAt: getIsoString(noteData.updatedAt) || getIsoString(settings.updatedAt) || "",
            versionCount,
            contentLength: noteData.content ? noteData.content.length : 0,
          };
        })
      );
      setPads(padList);
    } catch (err) {
      console.error("Admin loadPads error:", err);
      toast("Failed to load some admin records.", "error");
    } finally {
      setRefreshing(false);
    }
  };

  useEffect(() => {
    // Verify admin JWT cookie server-side — sessionStorage is not a security boundary
    const verify = async () => {
      try {
        const res = await fetch('/api/admin/heartbeat', {
          method: 'POST',
          credentials: 'include',
          cache: 'no-store',
        });
        if (res.ok) {
          setAuth(true);
        }
      } catch {
        // Show inline Admin Sign-In form
      } finally {
        setAuthChecked(true);
      }
    };
    verify();
    loadPads();
  }, []);

  useEffect(() => {
    if (auth) loadPads();
  }, [auth]);

  const visiblePads = pads.filter(p => showTrash ? p.isTrashed : !p.isTrashed);

  const searchedPads = visiblePads.filter(pad =>
    pad.name.toLowerCase().includes(search.toLowerCase())
  );

  const filteredFiles = allFiles.filter(file => {
    const ft = String(file.fileType || "");
    const q = fileSearch.trim().toLowerCase();
    if (q && !String(file.fileName || "").toLowerCase().includes(q) && !String(file.padId || "").toLowerCase().includes(q)) {
      return false;
    }
    if (fileFilter === "all") return true;
    if (fileFilter === "pdfs") return ft === "application/pdf";
    if (fileFilter === "images") return ft.startsWith("image/");
    if (fileFilter === "documents") return ft.includes("word") || ft.includes("text") || ft.includes("presentation") || ft.includes("excel");
    if (fileFilter === "archives") return ft.includes("zip") || ft.includes("tar") || ft.includes("rar");
    return true;
  });

  const isPadOnline = (p: PadData) => {
    if (!p.lastOpened) return false;
    return Date.now() - new Date(p.lastOpened).getTime() < 15 * 60 * 1000;
  };

  const filteredPads = searchedPads.filter(pad => {
    if (filterMode === "locked") return pad.locked;
    if (filterMode === "ghost") return pad.ghostMode;
    if (filterMode === "shadow") return pad.shadowMode;
    if (filterMode === "burn") return pad.burnAfterRead;
    if (filterMode === "online") return isPadOnline(pad);
    return true; // "all"
  }).sort((a, b) => {
    if (sortMode === "opens") return (b.totalOpens || 0) - (a.totalOpens || 0);
    if (sortMode === "name") return a.name.localeCompare(b.name);
    // default to recent
    return new Date(b.lastOpened || 0).getTime() - new Date(a.lastOpened || 0).getTime();
  });

  const onlinePadsCount = pads.filter(p => !p.isTrashed && isPadOnline(p)).length;

  const totalPads = pads.filter(p => !p.isTrashed).length;
  const lockedPads = pads.filter(p => !p.isTrashed && p.locked).length;
  const selfDeletePads = pads.filter(p => !p.isTrashed && p.selfDelete).length;
  const ghostPadsCount = pads.filter(p => !p.isTrashed && p.ghostMode).length;
  const shadowPadsCount = pads.filter(p => !p.isTrashed && p.shadowMode).length;
  const timeLockedPadsCount = pads.filter(p => !p.isTrashed && p.timeLocked).length;
  const trashCount = pads.filter(p => p.isTrashed).length;

  const managePad = async (padName: string) => {
    sessionStorage.setItem("adminAuth", "true");
    router.push(`/${padName}`);
  };

  const openPadPreview = async (padName: string) => {
    setPreviewPad({ name: padName, content: "", loading: true });
    try {
      const snap = await getDoc(doc(db, "notes", padName));
      const text = snap.exists() ? String(snap.data()?.content || "") : "";
      setPreviewPad({ name: padName, content: text, loading: false });
    } catch {
      setPreviewPad({ name: padName, content: "Unable to load pad content.", loading: false });
    }
  };

  const deleteGlobalFile = async (file: any) => {
    const confirmed = await confirm({ title: "Delete File", message: `Delete ${file.fileName} permanently?` });
    if (!confirmed) return;
    
    if (file.storageUrl && file.storageProvider) {
      fetch("/api/storage/delete", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ provider: file.storageProvider, url: file.storageUrl, key: file.storageKey }),
      }).catch(() => {});
    }
    if (file.chunkCount) {
      for (let i = 0; i < file.chunkCount; i++) {
        await deleteDoc(doc(db, "files", file.fileId, "chunks", i.toString())).catch(() => {});
      }
    }
    await deleteDoc(doc(db, "files", file.fileId));
    setAllFiles(prev => {
      const next = prev.filter(f => f.fileId !== file.fileId);
      const su = next.reduce((acc, f) => acc + Number(f.fileSize || 0), 0);
      setFileStats(s => ({ ...s, totalFiles: next.length, storageUsed: su }));
      return next;
    });
    toast("File deleted permanently", "success");
  };

  const lockPad = async (padName: string) => {
    const password = await prompt({ title: "Lock Pad", placeholder: `Set password for "${padName}"` });
    if (!password) return;
    await setDoc(doc(db, "padSettings", padName), {
      ...(await getDoc(doc(db, "padSettings", padName))).data(),
      locked: true,
      password,
    });
    setPads(prev => prev.map(p => p.name === padName ? { ...p, locked: true } : p));
    await promptAlert({ title: "Success", message: "Pad locked successfully." });
  };

  const unlockPad = async (padName: string) => {
    const settingsSnap = await getDoc(doc(db, "padSettings", padName));
    if (!settingsSnap.exists()) return;
    await setDoc(doc(db, "padSettings", padName), {
      ...settingsSnap.data(),
      locked: false,
      password: "",
    });
    setPads(prev => prev.map(p => p.name === padName ? { ...p, locked: false } : p));
    await promptAlert({ title: "Success", message: "Pad unlocked successfully." });
  };

  const selfDeleteControls = async (padName: string) => {
    const action = await prompt({ title: "Self Delete Options", placeholder: "Type 'set' or 'remove'..." });
    if (action === "set") {
      const minutes = await prompt({ title: "Self Delete", placeholder: "Delete after how many minutes?" });
      if (!minutes || isNaN(Number(minutes))) return;
      const deleteAt = new Date(Date.now() + Number(minutes) * 60000);
      await setDoc(doc(db, "padSettings", padName), {
        ...(await getDoc(doc(db, "padSettings", padName))).data(),
        selfDelete: true,
        deleteAt: deleteAt.toISOString(),
      });
      setPads(prev => prev.map(p => p.name === padName ? { ...p, selfDelete: true, deleteAt: deleteAt.toISOString() } : p));
      await promptAlert({ title: "Timer Set", message: "Self-delete timer updated." });
    }
    if (action === "remove") {
      const settingsSnap = await getDoc(doc(db, "padSettings", padName));
      if (!settingsSnap.exists()) return;
      await setDoc(doc(db, "padSettings", padName), {
        ...settingsSnap.data(),
        selfDelete: false,
        deleteAt: "",
      });
      setPads(prev => prev.map(p => p.name === padName ? { ...p, selfDelete: false, deleteAt: undefined } : p));
      await promptAlert({ title: "Timer Removed", message: "Self-delete removed." });
    }
  };

  const deletePad = async (padName: string, permanent: boolean = false, skipConfirm: boolean = false) => {
    if (permanent) {
      if (!skipConfirm) {
        const confirmDelete = await confirm({ 
          title: "DELETE PERMANENTLY", 
          message: `This action cannot be undone.\n\nType DELETE to permanently destroy "${padName}".`,
          requiredConfirmText: "DELETE"
        });
        if (confirmDelete !== true) return;
      }

      const q = query(collection(db, "files"), where("padId", "==", padName));
      const filesSnap = await getDocs(q);
      for (const fileDoc of filesSnap.docs) {
        const fileData = fileDoc.data();
        if (fileData.chunkCount) {
          for (let i = 0; i < fileData.chunkCount; i++) {
            await deleteDoc(doc(db, "files", fileDoc.id, "chunks", i.toString()));
          }
        }
        await deleteDoc(fileDoc.ref);
      }

      const snapsSnap = await getDocs(collection(db, "padVersions", padName, "snapshots")).catch(() => null);
      if (snapsSnap) {
        await Promise.all(snapsSnap.docs.map((s) => deleteDoc(s.ref).catch(() => {})));
      }
      await deleteDoc(doc(db, "notes", padName)).catch(() => {});
      await deleteDoc(doc(db, "padSettings", padName)).catch(() => {});
      setAllFiles(prev => prev.filter(f => f.padId !== padName));
      setPads(prev => prev.filter(p => p.name !== padName));
    } else {
      if (!skipConfirm) {
        const confirmTrash = await confirm({ title: "Move to Trash", message: `Move "${padName}" to trash?` });
        if (!confirmTrash) return;
      }
      
      const settingsSnap = await getDoc(doc(db, "padSettings", padName));
      await setDoc(doc(db, "padSettings", padName), {
        ...(settingsSnap.exists() ? settingsSnap.data() : {}),
        isTrashed: true,
        deletedAt: new Date().toISOString()
      });
      setPads(prev => prev.map(p => p.name === padName ? { ...p, isTrashed: true } : p));
    }

    if (!skipConfirm) {
      await promptAlert({ title: "Deleted", message: permanent ? "Pad permanently deleted." : "Pad moved to trash." });
    }
  };

  const restorePad = async (padName: string) => {
    const snap = await getDoc(doc(db, "padSettings", padName));
    await setDoc(doc(db, "padSettings", padName), {
      ...(snap.exists() ? snap.data() : {}),
      isTrashed: false,
      deletedAt: ""
    });
    setPads(prev => prev.map(p => p.name === padName ? { ...p, isTrashed: false } : p));
  };

  const advancedControls = async (padName: string) => {
        const action = await prompt({ title: "Advanced Controls", placeholder: "Type: shadow, ghost, time, decoy, burn, webhook" });
        const snap = await getDoc(doc(db, "padSettings", padName));
        const data = snap.exists() ? snap.data() : {};

        if (action === "webhook") {
           const url = await prompt({ title: "Webhook URL", placeholder: "https://..." });
           if (!url) return;
           await setDoc(doc(db, "padSettings", padName), { ...data, webhookUrl: url });
           await promptAlert({ title: "Webhook Set", message: "Webhook will fire on pad updates." });
        } else if (action === "shadow") {
       if (data.shadowMode) {
          await setDoc(doc(db, "padSettings", padName), { ...data, shadowMode: false, shadowKey: "" });
       } else {
          const key = await prompt({ title: "Shadow Mode", placeholder: "Enter secret shadow key:" });
          if (!key) return;
          await setDoc(doc(db, "padSettings", padName), { ...data, shadowMode: true, shadowKey: key });
       }
    } else if (action === "ghost") {
       await setDoc(doc(db, "padSettings", padName), { ...data, ghostMode: !data.ghostMode });
    } else if (action === "time") {
       if (data.timeLocked) {
          await setDoc(doc(db, "padSettings", padName), { ...data, timeLocked: false, unlockAt: "" });
       } else {
          const hours = await prompt({ title: "Time Lock", placeholder: "Lock for how many hours?" });
          if (!hours || isNaN(Number(hours))) return;
          const unlockAt = new Date(Date.now() + Number(hours) * 3600000).toISOString();
          await setDoc(doc(db, "padSettings", padName), { ...data, timeLocked: true, unlockAt });
       }
    } else if (action === "decoy") {
       const decoyPassword = await prompt({ title: "Decoy Password", placeholder: "Enter decoy password:" });
       if (!decoyPassword) return;
       const decoyContent = await prompt({ title: "Decoy Content", placeholder: "Enter fake content to show:" });
       await setDoc(doc(db, "padSettings", padName), { ...data, decoyPassword, decoyContent });
    } else if (action === "burn") {
       await setDoc(doc(db, "padSettings", padName), { ...data, burnAfterRead: !data.burnAfterRead });
    }
    
    await promptAlert({ title: "Success", message: "Advanced settings updated. Please refresh the page to see all changes." });
  };

  const createOneTimeUrl = async (padName: string) => {
    const id = Math.random().toString(36).substring(2, 10);
    await setDoc(doc(db, "oneTimeLinks", id), {
      padName,
      used: false,
      createdAt: new Date().toISOString()
    });
    await promptAlert({ title: "One-Time Link", message: `Generated:\n\n${window.location.origin}/o/${id}\n\n(Copy this now, it won't be shown again)` });
  };

  const handleBulkAction = async (action: "delete" | "lock" | "burn" | "archive" | "export") => {
    if (selectedPads.length === 0) return;
    
    if (action === "delete") {
      const isPermanent = showTrash;
      const confirmPayload: any = { 
        title: `Bulk Delete (${selectedPads.length})`, 
        message: `Are you sure you want to delete ${selectedPads.length} pads${isPermanent ? ' permanently' : ''}?` 
      };
      
      if (isPermanent) {
        confirmPayload.title = "DELETE PERMANENTLY";
        confirmPayload.message = `This action cannot be undone.\n\nAffected pads: ${selectedPads.length}\n\nType DELETE to confirm.`;
        confirmPayload.requiredConfirmText = "DELETE";
      }
      
      const confirmed = await confirm(confirmPayload);
      if (isPermanent ? confirmed !== true : !confirmed) return;
      
      for (const padName of selectedPads) {
        await deletePad(padName, isPermanent, true);
      }
      toast(`Successfully deleted ${selectedPads.length} pads`, "success");
    } else if (action === "lock") {
      const password = await prompt({ title: "Bulk Lock", placeholder: "Set password for selected pads" });
      if (!password) return;
      for (const padName of selectedPads) {
        await setDoc(doc(db, "padSettings", padName), {
          ...(await getDoc(doc(db, "padSettings", padName))).data(),
          locked: true,
          password,
        });
      }
      setPads(prev => prev.map(p => selectedPads.includes(p.name) ? { ...p, locked: true } : p));
      toast(`Successfully locked ${selectedPads.length} pads`, "success");
    } else if (action === "burn") {
      const confirmed = await confirm({ title: `Bulk Burn (${selectedPads.length})`, message: "Enable Burn After Read for selected pads?" });
      if (!confirmed) return;
      for (const padName of selectedPads) {
        await setDoc(doc(db, "padSettings", padName), {
          ...(await getDoc(doc(db, "padSettings", padName))).data(),
          burnAfterRead: true,
        });
      }
      setPads(prev => prev.map(p => selectedPads.includes(p.name) ? { ...p, burnAfterRead: true } : p));
      toast(`Enabled Burn After Read for ${selectedPads.length} pads`, "success");
    } else if (action === "archive") {
      // Archive is conceptually same as trashing/soft delete in this app, but if it has an isArchived field we'd set it.
      // Assuming we just move to trash for archive.
      const confirmed = await confirm({ title: `Bulk Archive (${selectedPads.length})`, message: "Move selected pads to trash?" });
      if (!confirmed) return;
      for (const padName of selectedPads) {
        await deletePad(padName, false, true);
      }
      toast(`Archived ${selectedPads.length} pads`, "success");
    } else if (action === "export") {
      try {
        const exportData = await Promise.all(
          selectedPads.map(async (padName) => {
            const padDoc = await getDoc(doc(db, "notes", padName));
            const settingsDoc = await getDoc(doc(db, "padSettings", padName));
            return {
              id: padName,
              content: padDoc.exists() ? padDoc.data().text : "",
              metadata: settingsDoc.exists() ? settingsDoc.data() : {}
            };
          })
        );
        const blob = new Blob([JSON.stringify(exportData, null, 2)], { type: "application/json" });
        const url = URL.createObjectURL(blob);
        const a = document.createElement("a");
        a.href = url;
        a.download = `padx-admin-export-${new Date().toISOString().split('T')[0]}.json`;
        a.click();
        URL.revokeObjectURL(url);
        toast(`Exported ${selectedPads.length} pads`, "success");
      } catch (err) {
        toast("Failed to export pads", "error");
      }
    }
    
    setSelectedPads([]);
  };

  const toggleSelectAll = () => {
    if (selectedPads.length === filteredPads.length) {
      setSelectedPads([]);
    } else {
      setSelectedPads(filteredPads.map(p => p.name));
    }
  };

  const totalFilesCount = allFiles.length;
  const totalPadsCount = pads.filter(p => !p.isTrashed).length;
  const lockedPadsCount = pads.filter(p => p.locked).length;
  const readOnlyPadsCount = pads.filter(p => p.readOnly).length;
  const expiringPadsCount = pads.filter(p => p.selfDelete && p.deleteAt && new Date(p.deleteAt).getTime() > Date.now()).length;
  const expiredPadsCount = pads.filter(p => p.selfDelete && p.deleteAt && new Date(p.deleteAt).getTime() <= Date.now()).length;
  const snapshotPads = pads.filter(p => (p.versionCount || 0) > 0);
  const totalVersionsCount = snapshotPads.reduce((acc, p) => acc + (p.versionCount || 0), 0);

  const recentActivity = [
    ...pads.filter(p => p.lastOpened).map(p => ({ id: p.name + '-pad', type: 'Pad', label: `Pad opened: ${p.name}`, time: new Date(p.lastOpened!).getTime(), icon: FileText, color: 'text-purple-400' })),
    ...allFiles.map(f => ({ id: f.fileId + '-file', type: 'File', label: `File uploaded: ${f.fileName}`, time: new Date(f.uploadedAt).getTime(), icon: FileIcon, color: 'text-emerald-400' }))
  ].sort((a, b) => b.time - a.time).slice(0, 8);

  const dbStatus = !refreshing ? "Operational" : "Checking...";

  if (!authChecked) {
    return (
      <div className="min-h-screen bg-background text-foreground flex items-center justify-center font-sans relative overflow-hidden">
        <AntigravityParticles isDark={isDark} />
        <p className="text-sm font-mono text-slate-500 dark:text-zinc-400 animate-pulse relative z-10">Verifying admin session...</p>
      </div>
    );
  }

  if (!auth) {
    return (
      <div className="min-h-screen bg-background text-foreground flex items-center justify-center font-sans p-6 relative overflow-hidden">
        <AntigravityParticles isDark={isDark} />
        <div className="fixed top-5 right-5 z-20">
          <ThemeToggle />
        </div>
        <form
          onSubmit={async (e) => {
            e.preventDefault();
            if (!adminPwdInput.trim()) return;
            setAdminLoggingIn(true);
            setAdminLoginError(null);
            try {
              const res = await fetch("/api/admin/auth", {
                method: "POST",
                headers: { "Content-Type": "application/json" },
                credentials: "include",
                cache: "no-store",
                body: JSON.stringify({ password: adminPwdInput }),
              });
              if (res.ok) {
                sessionStorage.setItem("adminAuth", "true");
                setAuth(true);
              } else {
                setAdminLoginError("Incorrect admin password.");
              }
            } catch {
              setAdminLoginError("Authentication request failed.");
            } finally {
              setAdminLoggingIn(false);
            }
          }}
          className="w-full max-w-sm bg-white/88 dark:bg-zinc-950/85 backdrop-blur-2xl border border-slate-900/12 dark:border-white/15 rounded-3xl p-8 shadow-2xl flex flex-col items-center text-center gap-4 relative z-10"
        >
          <div className="w-14 h-14 rounded-2xl bg-emerald-500/15 border border-emerald-500/30 text-emerald-500 flex items-center justify-center">
            <Shield size={26} />
          </div>
          <div>
            <h1 className="text-xl font-extrabold">Admin Command Center</h1>
            <p className="text-xs text-slate-500 dark:text-zinc-400 mt-1">Enter your admin password to continue.</p>
          </div>
          <input
            type="password"
            value={adminPwdInput}
            onChange={(e) => setAdminPwdInput(e.target.value)}
            placeholder="Admin password"
            autoFocus
            className="w-full px-4 py-2.5 rounded-2xl bg-slate-900/5 dark:bg-white/8 border border-slate-900/12 dark:border-white/15 focus:border-emerald-500 outline-none text-sm text-center"
          />
          {adminLoginError && <p className="text-xs text-rose-500 font-medium">{adminLoginError}</p>}
          <div className="flex gap-2 w-full">
            <button
              type="button"
              onClick={() => router.push("/")}
              className="flex-1 py-2.5 rounded-2xl bg-slate-900/5 hover:bg-slate-900/10 dark:bg-white/8 dark:hover:bg-white/15 border border-slate-900/10 dark:border-white/15 text-xs font-semibold"
            >
              Back
            </button>
            <button
              type="submit"
              disabled={adminLoggingIn || !adminPwdInput.trim()}
              className="flex-1 py-2.5 rounded-2xl bg-slate-900 text-white dark:bg-white dark:text-black font-bold text-xs hover:opacity-90 disabled:opacity-50"
            >
              {adminLoggingIn ? "Signing in..." : "Unlock"}
            </button>
          </div>
        </form>
      </div>
    );
  }

  return (
    <ErrorBoundary>
    <div className="min-h-screen bg-background text-foreground font-sans relative overflow-hidden transition-colors duration-500">
      <AntigravityParticles isDark={isDark} />
      <AdminHeartbeat />

      <PromptModal isOpen={isOpen} config={config} onClose={handleClose} />
      {selectedAdminPad && <AdminPadDetails pad={selectedAdminPad} onClose={() => setSelectedAdminPad(null)} />}
      {showAdvancedTools && <AdvancedGlobalTools onClose={() => setShowAdvancedTools(false)} />}
      
      <header className="fixed top-5 left-1/2 -translate-x-1/2 w-[calc(100%-2rem)] max-w-6xl bg-white/84 dark:bg-zinc-950/82 backdrop-blur-2xl backdrop-saturate-150 border border-slate-900/10 dark:border-white/12 rounded-3xl z-50 px-6 py-3.5 flex items-center justify-between gap-4 shadow-xl">
        <h1 className="text-lg sm:text-xl font-extrabold tracking-tight flex items-center gap-2.5">
          <div className="w-9 h-9 rounded-2xl bg-emerald-500/15 border border-emerald-500/30 text-emerald-500 flex items-center justify-center">
            <Shield size={18} />
          </div>
          <span>Command Center</span>
        </h1>
        
        <div className="flex items-center gap-2">
          <button
            onClick={loadPads}
            disabled={refreshing}
            className="p-2 rounded-2xl bg-slate-900/5 hover:bg-slate-900/10 dark:bg-white/8 dark:hover:bg-white/15 border border-slate-900/10 dark:border-white/12 transition-all"
            title="Refresh All Data"
          >
            <RefreshCw size={15} className={refreshing ? "animate-spin text-emerald-500" : ""} />
          </button>
          <button
            onClick={async () => {
              const slug = await prompt({
                title: "Create New Pad",
                message: "Enter pad keyword:",
                placeholder: "e.g. project-notes",
              });
              if (slug && slug.trim()) {
                const cleaned = slug.trim().toLowerCase().replace(/[^a-z0-9-_]/g, "");
                if (cleaned) router.push(`/admin/edit/${cleaned}`);
              }
            }}
            className="hidden sm:flex items-center gap-1.5 px-3.5 py-2 rounded-2xl bg-emerald-500 hover:bg-emerald-600 text-white font-bold text-xs transition-all shadow-sm"
          >
            <Plus size={14} /> New Pad
          </button>
          <ThemeToggle />
          <button
            onClick={() => router.push("/")}
            className="flex items-center gap-2 px-4 py-2 rounded-2xl bg-slate-900/5 hover:bg-slate-900/10 dark:bg-white/8 dark:hover:bg-white/15 font-semibold text-xs transition-all border border-slate-900/10 dark:border-white/12"
          >
            <Home size={15} />
            <span className="hidden sm:inline">Home</span>
          </button>
        </div>
      </header>

      <main className="max-w-7xl mx-auto px-5 pt-28 pb-20 relative z-10">
        
        {adminTab === "landing" && (
          <div className="animate-in fade-in slide-in-from-bottom-4 duration-500 space-y-10">
            {/* 1. Header */}
            <div className="flex flex-wrap items-center justify-between gap-4">
              <div>
                <h1 className="text-2xl sm:text-3xl font-extrabold tracking-tight">Hello SAM</h1>
                <p className="text-xs text-slate-500 dark:text-zinc-400 mt-0.5">System overview, pads, files & snapshot history</p>
              </div>
              <div className="flex items-center gap-2">
                <button
                  onClick={() => setAdminTab("p2p")}
                  className="flex items-center gap-2 px-4 py-2.5 rounded-2xl bg-white/84 dark:bg-zinc-900/82 backdrop-blur-xl hover:scale-[1.02] transition-all border border-slate-900/10 dark:border-white/12 text-xs font-bold shadow-md"
                >
                  <Radio size={15} className="text-sky-500" /> P2P ({p2pDocs.length})
                </button>
                <button
                  onClick={() => setAdminTab("snapshots")}
                  className="flex items-center gap-2 px-4 py-2.5 rounded-2xl bg-white/84 dark:bg-zinc-900/82 backdrop-blur-xl hover:scale-[1.02] transition-all border border-slate-900/10 dark:border-white/12 text-xs font-bold shadow-md"
                >
                  <Clock size={15} className="text-emerald-500" /> Snapshots ({totalVersionsCount})
                </button>
                <button
                  onClick={() => setShowAdvancedTools(true)}
                  className="flex items-center gap-2 px-4 py-2.5 rounded-2xl bg-slate-900 text-white dark:bg-white dark:text-black hover:opacity-90 transition-all text-xs font-bold shadow-md"
                >
                  <Settings size={15} /> Advanced Tools
                </button>
              </div>
            </div>

            {/* 2. Counters */}
            <div className="flex flex-nowrap overflow-x-auto sm:overflow-visible sm:grid sm:grid-cols-4 lg:grid-cols-8 gap-3.5 pb-3 sm:pb-0 hide-scrollbar">
              {[
                { label: "Total Files", val: totalFilesCount, cls: "text-foreground", onClick: () => { setAdminTab("dashboard"); setFileFilter("all"); } },
                { label: "Total Pads", val: totalPadsCount, cls: "text-foreground", onClick: () => { setAdminTab("pads"); setFilterMode("all"); setShowTrash(false); } },
                { label: "Locked", val: lockedPadsCount, cls: "text-sky-500", onClick: () => { setAdminTab("pads"); setFilterMode("locked"); setShowTrash(false); } },
                { label: "Read Only", val: readOnlyPadsCount, cls: "text-emerald-500" },
                { label: "Online (15m)", val: onlinePadsCount, cls: "text-emerald-500", onClick: () => { setAdminTab("pads"); setFilterMode("online"); setShowTrash(false); } },
                { label: "Expiring", val: expiringPadsCount, cls: "text-amber-500" },
                { label: "Expired", val: expiredPadsCount, cls: "text-rose-500" },
                { label: "Snapshots", val: totalVersionsCount, cls: "text-indigo-500", onClick: () => setAdminTab("snapshots") },
              ].map((c) => (
                <div
                  key={c.label}
                  onClick={c.onClick}
                  className={`min-w-[130px] flex-shrink-0 bg-white/84 dark:bg-zinc-900/82 backdrop-blur-xl border border-slate-900/10 dark:border-white/12 rounded-3xl p-4 flex flex-col items-center justify-center shadow-md ${
                    c.onClick ? "cursor-pointer hover:-translate-y-0.5 hover:shadow-lg transition-all" : ""
                  }`}
                >
                  <span className="text-[10px] text-slate-500 dark:text-zinc-400 font-bold uppercase tracking-widest mb-1 text-center">{c.label}</span>
                  <span className={`text-2xl font-extrabold ${c.cls}`}>{c.val}</span>
                </div>
              ))}
            </div>

            <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
              {/* 3. Recent Activity */}
              <div>
                <h2 className="text-base font-extrabold mb-3 flex items-center gap-2"><Activity size={18} className="text-emerald-500" /> Recent Activity</h2>
                <div className="bg-white/84 dark:bg-zinc-900/82 backdrop-blur-xl border border-slate-900/10 dark:border-white/12 rounded-3xl p-5 h-64 overflow-y-auto shadow-lg">
                  {recentActivity.length === 0 ? (
                    <p className="text-slate-500 dark:text-zinc-400 italic text-sm">No recent activity</p>
                  ) : (
                    <div className="space-y-3.5">
                      {recentActivity.map((activity, i) => (
                        <div key={activity.id + i} className="flex items-start gap-3">
                          <div className={`mt-0.5 p-2 rounded-xl bg-slate-900/5 dark:bg-white/10 ${activity.color}`}>
                            <activity.icon size={14} />
                          </div>
                          <div>
                            <p className="text-sm font-medium"><span className="font-bold opacity-60">[{activity.type}]</span> {activity.label}</p>
                            <p className="text-xs text-slate-500 dark:text-zinc-400" suppressHydrationWarning>{new Date(activity.time).toLocaleString()}</p>
                          </div>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              </div>

              <div className="space-y-5">
                {/* 4. Attention Required */}
                <div>
                  <h2 className="text-base font-extrabold mb-3 flex items-center gap-2 text-rose-500"><AlertTriangle size={18} /> Attention Required</h2>
                  <div className="bg-white/84 dark:bg-zinc-900/82 backdrop-blur-xl border border-slate-900/10 dark:border-white/12 rounded-3xl p-5 shadow-lg">
                    {expiringPadsCount === 0 && expiredPadsCount === 0 ? (
                      <p className="text-emerald-500 font-bold text-sm flex items-center gap-2"><Check size={17} /> Everything looks good</p>
                    ) : (
                      <div className="space-y-2 text-sm font-medium">
                        {expiringPadsCount > 0 && <p className="text-amber-500 flex items-center gap-2">⚠ {expiringPadsCount} pad{expiringPadsCount !== 1 ? 's' : ''} expire soon</p>}
                        {expiredPadsCount > 0 && <p className="text-rose-500 flex items-center gap-2">⚠ {expiredPadsCount} pad{expiredPadsCount !== 1 ? 's' : ''} have expired</p>}
                      </div>
                    )}
                  </div>
                </div>

                {/* 5 & 6. System Status and Admin Session */}
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  <div className="bg-white/84 dark:bg-zinc-900/82 backdrop-blur-xl border border-slate-900/10 dark:border-white/12 rounded-3xl p-5 shadow-lg">
                    <h3 className="text-xs font-extrabold uppercase tracking-widest text-slate-500 dark:text-zinc-400 mb-3">System Status</h3>
                    <div className="space-y-2 text-xs font-medium">
                      <p className="flex items-center gap-2">
                        <span className={dbStatus === "Operational" ? "text-emerald-500" : "text-amber-500"}>●</span> 
                        Database — {dbStatus}
                      </p>
                      <p className="flex items-center gap-2">
                        <span className={dbStatus === "Operational" ? "text-emerald-500" : "text-amber-500"}>●</span> 
                        Storage — {dbStatus}
                      </p>
                      <p className="flex items-center gap-2"><span className="text-emerald-500">●</span> Authentication — Operational</p>
                      <p className="flex items-center gap-2"><span className="text-emerald-500">●</span> Synchronization — Operational</p>
                    </div>
                  </div>

                  <div className="bg-white/84 dark:bg-zinc-900/82 backdrop-blur-xl border border-slate-900/10 dark:border-white/12 rounded-3xl p-5 shadow-lg">
                    <h3 className="text-xs font-extrabold uppercase tracking-widest text-slate-500 dark:text-zinc-400 mb-3">Admin Session</h3>
                    <div className="space-y-2 text-xs font-medium">
                      <p className="text-emerald-500 font-bold">Session: Active</p>
                      <p className="text-slate-500 dark:text-zinc-400">Started: {new Date().toLocaleTimeString()}</p>
                    </div>
                  </div>
                </div>
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-5 pt-2">
              <button 
                onClick={() => setAdminTab("dashboard")}
                className="group rounded-3xl bg-white/84 dark:bg-zinc-900/82 backdrop-blur-xl border border-slate-900/10 dark:border-white/12 p-6 text-left hover:shadow-xl transition-all duration-300 hover:-translate-y-1 shadow-lg"
              >
                <div className="w-11 h-11 rounded-2xl bg-sky-500/15 text-sky-500 flex items-center justify-center mb-4">
                  <Folder size={22} />
                </div>
                <h3 className="text-xl font-extrabold mb-1">Files</h3>
                <p className="text-xs text-slate-500 dark:text-zinc-400">Open File Command Center</p>
              </button>
              
              <button 
                onClick={() => setAdminTab("pads")}
                className="group rounded-3xl bg-white/84 dark:bg-zinc-900/82 backdrop-blur-xl border border-slate-900/10 dark:border-white/12 p-6 text-left hover:shadow-xl transition-all duration-300 hover:-translate-y-1 shadow-lg"
              >
                <div className="w-11 h-11 rounded-2xl bg-purple-500/15 text-purple-500 flex items-center justify-center mb-4">
                  <FileText size={22} />
                </div>
                <h3 className="text-xl font-extrabold mb-1">Pads</h3>
                <p className="text-xs text-slate-500 dark:text-zinc-400">Open Pad Manager</p>
              </button>

              <button 
                onClick={() => setAdminTab("snapshots")}
                className="group rounded-3xl bg-white/84 dark:bg-zinc-900/82 backdrop-blur-xl border border-slate-900/10 dark:border-white/12 p-6 text-left hover:shadow-xl transition-all duration-300 hover:-translate-y-1 shadow-lg"
              >
                <div className="w-11 h-11 rounded-2xl bg-emerald-500/15 text-emerald-500 flex items-center justify-center mb-4">
                  <Clock size={22} />
                </div>
                <h3 className="text-xl font-extrabold mb-1">Snapshots</h3>
                <p className="text-xs text-slate-500 dark:text-zinc-400">{totalVersionsCount} saved versions</p>
              </button>

              <button 
                onClick={() => router.push("/admin/activity")}
                className="group rounded-3xl bg-white/84 dark:bg-zinc-900/82 backdrop-blur-xl border border-slate-900/10 dark:border-white/12 p-6 text-left hover:shadow-xl transition-all duration-300 hover:-translate-y-1 shadow-lg"
              >
                <div className="w-11 h-11 rounded-2xl bg-amber-500/15 text-amber-500 flex items-center justify-center mb-4">
                  <Activity size={22} />
                </div>
                <h3 className="text-xl font-extrabold mb-1">Activity</h3>
                <p className="text-xs text-slate-500 dark:text-zinc-400">Historical Sessions</p>
              </button>
            </div>
          </div>
        )}

        {adminTab === "p2p" && (
          <div className="animate-in fade-in slide-in-from-bottom-4 duration-500 space-y-6">
            <div className="flex flex-wrap items-center justify-between gap-4">
              <div className="flex items-center gap-3">
                <button
                  onClick={() => setAdminTab("landing")}
                  className="p-2 rounded-full bg-white/84 dark:bg-zinc-900/82 border border-slate-900/10 dark:border-white/12 hover:scale-105 transition"
                >
                  <ArrowLeft size={18} />
                </button>
                <div>
                  <h2 className="text-xl font-extrabold flex items-center gap-2">
                    <Radio size={22} className="text-sky-500" /> P2P Drops, Rooms & Connect Threads
                  </h2>
                  <p className="text-xs text-slate-500 dark:text-zinc-400">
                    {p2pDocs.length} signaling/chat records in Firestore
                  </p>
                </div>
              </div>
              {p2pDocs.filter((d) => d.kind === "drop").length > 0 && (
                <button
                  onClick={async () => {
                    const ok = await confirm({
                      title: "Purge P2P Drops",
                      message: `Delete all ${p2pDocs.filter((d) => d.kind === "drop").length} P2P drop signaling records?`,
                      confirmText: "Purge Drops",
                    });
                    if (!ok) return;
                    await Promise.all(
                      p2pDocs.filter((d) => d.kind === "drop").map((d) => deleteDoc(doc(db, "files", d.id)).catch(() => {}))
                    );
                    toast("Purged P2P drop records.", "success");
                    loadPads();
                  }}
                  className="px-4 py-2 rounded-2xl bg-rose-500 hover:bg-rose-600 text-white text-xs font-bold flex items-center gap-1.5"
                >
                  <Trash size={14} /> Purge Stale Drops
                </button>
              )}
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
              {p2pDocs.map((item) => (
                <div
                  key={item.id}
                  className="bg-white/84 dark:bg-zinc-900/82 backdrop-blur-xl border border-slate-900/10 dark:border-white/12 rounded-3xl p-5 shadow-md flex items-center justify-between gap-3"
                >
                  <div className="min-w-0">
                    <span className="px-2 py-0.5 rounded-full text-[10px] font-mono font-bold uppercase bg-sky-500/15 text-sky-500">
                      {item.kind}
                    </span>
                    <p className="text-sm font-bold truncate mt-1">{item.label}</p>
                    {item.createdAt && (
                      <p className="text-[11px] text-slate-500 dark:text-zinc-400">
                        {new Date(item.createdAt).toLocaleString()}
                      </p>
                    )}
                  </div>
                  <button
                    onClick={async () => {
                      await deleteDoc(doc(db, "files", item.id)).catch(() => {});
                      toast(`Removed ${item.label}`, "info");
                      loadPads();
                    }}
                    className="p-2 rounded-xl text-rose-500 hover:bg-rose-500/15 shrink-0"
                    title="Delete record"
                  >
                    <Trash size={15} />
                  </button>
                </div>
              ))}
              {p2pDocs.length === 0 && (
                <div className="col-span-full bg-white/84 dark:bg-zinc-900/82 rounded-3xl p-8 text-center text-sm text-slate-500">
                  No active P2P drops, rooms, or connect records.
                </div>
              )}
            </div>
          </div>
        )}

        {adminTab === "snapshots" && (
          <div className="animate-in fade-in slide-in-from-bottom-4 duration-500 space-y-6">
            <div className="flex items-center gap-3">
              <button
                onClick={() => setAdminTab("landing")}
                className="p-2 rounded-full bg-white/84 dark:bg-zinc-900/82 border border-slate-900/10 dark:border-white/12 hover:scale-105 transition"
              >
                <ArrowLeft size={18} />
              </button>
              <div>
                <h2 className="text-xl font-extrabold flex items-center gap-2">
                  <Clock size={22} className="text-emerald-500" /> Pad Snapshots & Time Machine
                </h2>
                <p className="text-xs text-slate-500 dark:text-zinc-400">
                  {snapshotPads.length} pads with {totalVersionsCount} saved snapshots
                </p>
              </div>
            </div>

            {snapshotPads.length === 0 ? (
              <div className="bg-white/84 dark:bg-zinc-900/82 backdrop-blur-xl border border-slate-900/10 dark:border-white/12 rounded-3xl p-10 text-center text-sm text-slate-500 dark:text-zinc-400">
                No snapshots saved yet across any pad.
              </div>
            ) : (
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-5">
                {snapshotPads.map((pad) => (
                  <div
                    key={pad.name}
                    className="bg-white/84 dark:bg-zinc-900/82 backdrop-blur-xl border border-slate-900/10 dark:border-white/12 rounded-3xl p-6 shadow-lg flex flex-col gap-4"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <div className="flex items-center gap-3 min-w-0">
                        <div className="w-10 h-10 rounded-2xl bg-emerald-500/15 text-emerald-500 flex items-center justify-center shrink-0">
                          <Clock size={18} />
                        </div>
                        <div className="min-w-0">
                          <h3 className="text-base font-extrabold truncate">#{pad.name}</h3>
                          <p className="text-xs text-slate-500 dark:text-zinc-400">
                            {pad.versionCount} snapshot{pad.versionCount === 1 ? "" : "s"}
                          </p>
                        </div>
                      </div>
                      <button
                        onClick={() => managePad(pad.name)}
                        className="p-2 rounded-xl bg-slate-900/5 dark:bg-white/8 hover:opacity-80"
                        title="Open Pad"
                      >
                        <ExternalLink size={15} />
                      </button>
                    </div>
                    <button
                      onClick={() => setHistoryPad(pad.name)}
                      className="w-full py-2.5 px-4 rounded-2xl bg-emerald-500 hover:bg-emerald-600 text-white text-xs font-extrabold transition"
                    >
                      Inspect & Restore Snapshots
                    </button>
                  </div>
                ))}
              </div>
            )}
          </div>
        )}

        {adminTab === "dashboard" && (
          <div className="animate-in fade-in slide-in-from-bottom-4 duration-500">
            <div className="flex items-center gap-4 mb-6">
              <button onClick={() => setAdminTab("landing")} className="p-2 rounded-full bg-white/84 dark:bg-zinc-900/82 border border-slate-900/10 dark:border-white/12 hover:scale-105 transition"><ArrowLeft size={20} /></button>
              <h2 className="text-xl font-extrabold flex items-center gap-2"><Database size={22} className="text-sky-500" /> Storage Metrics</h2>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-6 gap-4 mb-12">
              <StatCard icon={FileIcon} title="Total Files" count={fileStats.totalFiles} color="sky" onClick={() => setFileFilter("all")} active={fileFilter === "all"} />
              <StatCard icon={Database} title="Storage Used" count={`${(fileStats.storageUsed / 1024 / 1024).toFixed(2)} MB`} color="emerald" />
              <StatCard icon={FileText} title="PDFs" count={fileStats.pdfs} color="purple" onClick={() => setFileFilter("pdfs")} active={fileFilter === "pdfs"} />
              <StatCard icon={ImageIcon} title="Images" count={fileStats.images} color="pink" onClick={() => setFileFilter("images")} active={fileFilter === "images"} />
              <StatCard icon={FileText} title="Documents" count={fileStats.documents} color="emerald" onClick={() => setFileFilter("documents")} active={fileFilter === "documents"} />
              <StatCard icon={Archive} title="Archives" count={fileStats.archives} color="amber" onClick={() => setFileFilter("archives")} active={fileFilter === "archives"} />
            </div>

            <div className="flex flex-wrap items-center justify-between gap-4 mb-4 mt-10">
              <h2 className="text-xl font-extrabold flex items-center gap-2.5 tracking-tight"><Database size={22} className="text-purple-500" /> Global File Index {fileFilter !== "all" && <span className="text-xs font-bold text-purple-500 bg-purple-500/10 px-3 py-1 rounded-full ml-2">Filtered: {fileFilter}</span>}</h2>
              <div className="flex items-center gap-2 px-3.5 py-2 rounded-2xl bg-white/84 dark:bg-zinc-900/82 border border-slate-900/10 dark:border-white/12 w-full sm:w-72">
                <Search size={14} className="text-slate-400 shrink-0" />
                <input
                  value={fileSearch}
                  onChange={(e) => setFileSearch(e.target.value)}
                  placeholder="Search filename or pad..."
                  className="bg-transparent text-xs outline-none flex-1"
                />
              </div>
            </div>
            <div className="bg-white/85 dark:bg-zinc-900/82 backdrop-blur-2xl border border-slate-900/10 dark:border-white/12 rounded-3xl overflow-hidden shadow-xl">
              <div className="overflow-x-auto">
                <table className="w-full text-left border-collapse">
                  <thead>
                    <tr className="bg-slate-900/5 dark:bg-black/40 text-slate-500 dark:text-zinc-400 text-xs uppercase tracking-widest">
                      <th className="p-4 font-bold">Name</th>
                      <th className="p-4 font-bold">Pad</th>
                      <th className="p-4 font-bold">Type</th>
                      <th className="p-4 font-bold">Size</th>
                      <th className="p-4 font-bold">Uploaded</th>
                      <th className="p-4 font-bold">Views</th>
                      <th className="p-4 font-bold text-right pr-6">Actions</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-900/8 dark:divide-white/8">
                    {filteredFiles.slice(0, 50).map(file => (
                      <tr key={file.fileId} className="hover:bg-slate-900/4 dark:hover:bg-white/5 transition-colors group">
                        <td className="p-4 flex items-center gap-3">
                          <div className="p-2 bg-slate-900/5 dark:bg-white/10 rounded-xl group-hover:scale-105 transition-all">{getFileIcon(file.fileType)}</div>
                          <span className="font-semibold truncate max-w-[200px]" title={file.fileName}>{file.fileName}</span>
                        </td>
                        <td className="p-4 font-mono text-sm cursor-pointer hover:underline" onClick={() => managePad(file.padId)}>{file.padId}</td>
                        <td className="p-4 text-slate-500 dark:text-zinc-400 text-sm">{file.fileType.split('/')[1] || file.fileType}</td>
                        <td className="p-4 text-slate-500 dark:text-zinc-400 font-mono text-sm">{(file.fileSize / 1024 / 1024).toFixed(2)} MB</td>
                        <td className="p-4 text-slate-500 dark:text-zinc-400 text-sm">{new Date(file.uploadedAt).toLocaleDateString()}</td>
                        <td className="p-4 text-slate-500 dark:text-zinc-400 font-mono text-sm">{file.totalViews || 0}</td>
                        <td className="p-4 text-right pr-6">
                          <button onClick={() => managePad(file.padId)} className="p-2 hover:bg-slate-900/8 dark:hover:bg-white/10 rounded-xl transition-colors mr-1" title="Jump to Pad to View">
                            <ExternalLink size={16} />
                          </button>
                          <button onClick={() => deleteGlobalFile(file)} className="p-2 text-rose-500 hover:bg-rose-500/15 rounded-xl transition-colors" title="Delete File">
                            <Trash size={16} />
                          </button>
                        </td>
                      </tr>
                    ))}
                    {filteredFiles.length === 0 && (
                      <tr>
                        <td colSpan={7} className="p-8 text-center text-slate-500">
                          No files found {fileFilter !== "all" ? `for category: ${fileFilter}` : ""}
                        </td>
                      </tr>
                    )}
                  </tbody>
                </table>
              </div>
            </div>
          </div>
        )}

        {adminTab === "pads" && (
          <div className="animate-in fade-in slide-in-from-bottom-4 duration-500">
            <div className="flex items-center gap-4 mb-8">
              <button onClick={() => setAdminTab("landing")} className="p-2 hover:bg-white/10 rounded-full text-slate-400 hover:text-white transition"><ArrowLeft size={20} /></button>
              <h2 className="text-xl font-bold flex items-center gap-2 text-purple-400"><FileText size={24} /> Pad Manager</h2>
            </div>
            <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-4 mb-8">
              <div 
                onClick={() => { setFilterMode("all"); setShowTrash(false); }}
                className={`border rounded-2xl p-4 flex flex-col items-center justify-center cursor-pointer transition-all hover:-translate-y-1 ${!showTrash && filterMode === "all" ? "bg-white/10 border-white/30 shadow-[0_0_15px_rgba(255,255,255,0.1)] ring-1 ring-white/30" : "glass-clear border-white/10 hover:bg-white/10"}`}>
                <span className="text-2xl font-bold text-white">{totalPads}</span>
                <span className="text-xs text-slate-400 uppercase tracking-widest mt-1">Total Pads</span>
              </div>
              <div 
                onClick={() => { setFilterMode("locked"); setShowTrash(false); }}
                className={`border rounded-2xl p-4 flex flex-col items-center justify-center cursor-pointer transition-all hover:-translate-y-1 ${!showTrash && filterMode === "locked" ? "bg-white/15 border-white/40 shadow-[0_0_15px_rgba(255,255,255,0.1)] ring-1 ring-white/40" : "glass-clear border-white/10 hover:bg-white/10"}`}>
                <span className="text-2xl font-bold text-white">{lockedPads}</span>
                <span className="text-xs text-white/70 uppercase tracking-widest mt-1">Locked</span>
              </div>
              <div 
                onClick={() => { setFilterMode("burn"); setShowTrash(false); }}
                className={`border rounded-2xl p-4 flex flex-col items-center justify-center cursor-pointer transition-all hover:-translate-y-1 ${!showTrash && filterMode === "burn" ? "bg-orange-500/20 border-orange-500/50 shadow-[0_0_15px_rgba(249,115,22,0.2)] ring-1 ring-orange-500/50" : "bg-orange-500/10 border-orange-500/20 hover:bg-orange-500/20"}`}>
                <span className="text-2xl font-bold text-orange-400">{pads.filter(p => p.burnAfterRead).length}</span>
                <span className="text-xs text-orange-400/70 uppercase tracking-widest mt-1">Burn</span>
              </div>
              <div 
                onClick={() => { setFilterMode("ghost"); setShowTrash(false); }}
                className={`border rounded-2xl p-4 flex flex-col items-center justify-center cursor-pointer transition-all hover:-translate-y-1 ${!showTrash && filterMode === "ghost" ? "bg-purple-500/20 border-purple-500/50 shadow-[0_0_15px_rgba(168,85,247,0.2)] ring-1 ring-purple-500/50" : "bg-purple-500/10 border-purple-500/20 hover:bg-purple-500/20"}`}>
                <span className="text-2xl font-bold text-purple-400">{ghostPadsCount}</span>
                <span className="text-xs text-purple-400/70 uppercase tracking-widest mt-1">Ghost</span>
              </div>
              <div 
                onClick={() => { setFilterMode("shadow"); setShowTrash(false); }}
                className={`border rounded-2xl p-4 flex flex-col items-center justify-center cursor-pointer transition-all hover:-translate-y-1 ${!showTrash && filterMode === "shadow" ? "bg-white/15 border-white/40 shadow-[0_0_15px_rgba(255,255,255,0.1)] ring-1 ring-white/40" : "glass-clear border-white/10 hover:bg-white/10"}`}>
                <span className="text-2xl font-bold text-white">{shadowPadsCount}</span>
                <span className="text-xs text-white/70 uppercase tracking-widest mt-1">Shadow</span>
              </div>
              <div 
                onClick={() => { setShowTrash(true); setFilterMode("all"); }}
                className={`border rounded-2xl p-4 flex flex-col items-center justify-center cursor-pointer transition-all hover:-translate-y-1 ${showTrash ? "bg-rose-500/20 border-rose-500/50 shadow-[0_0_15px_rgba(244,63,94,0.2)] ring-1 ring-rose-500/50" : "bg-rose-500/10 border-rose-500/20 hover:bg-rose-500/20"}`}>
                <span className="text-2xl font-bold text-rose-400">{trashCount}</span>
                <span className="text-xs text-rose-400/70 uppercase tracking-widest mt-1">Trash</span>
              </div>
            </div>
            <div className="flex flex-col sm:flex-row items-center justify-between gap-4 mb-8">
              <div className="relative w-full max-w-md group">
                <Search className="absolute left-5 top-1/2 -translate-y-1/2 text-slate-400 group-focus-within:text-white transition-colors" size={20} />
                <input
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  placeholder="Search network matrix..."
                  className="w-full pl-14 pr-5 py-4 rounded-2xl bg-black/20 border border-white/10 focus:border-white focus:ring-4 focus:ring-white/20 outline-none transition-all text-lg text-white placeholder-slate-500 shadow-inner backdrop-blur-md"
                />
              </div>

              <button
                onClick={() => {
                  setShowTrash(!showTrash);
                  setSelectedPads([]);
                }}
                className={`flex items-center gap-2 px-6 py-4 rounded-2xl font-semibold transition-all shadow-sm ${showTrash ? 'bg-red-500/20 text-red-400 border border-red-500/50 shadow-[0_0_15px_rgba(239,68,68,0.2)]' : 'glass-clear border border-white/10 hover:bg-white/10 text-gray-300'}`}
              >
                <Trash size={20} />
                {showTrash ? "Exit Trash Sector" : "View Trash Sector"}
              </button>
            </div>

            {selectedPads.length > 0 && (
              <div className="bg-white/10 border border-white/20 rounded-2xl p-4 mb-6 flex items-center justify-between animate-in fade-in slide-in-from-top-4 flex-wrap gap-4">
                <span className="text-white font-medium">{selectedPads.length} pads selected</span>
                <div className="flex flex-wrap gap-3">
                  <button onClick={() => setSelectedPads([])} className="px-4 py-2 text-sm font-semibold text-slate-300 hover:text-white transition-colors">Cancel</button>
                  <button onClick={() => handleBulkAction("lock")} className="px-3 py-2 text-sm font-bold bg-white text-black hover:bg-white/90 rounded-lg flex items-center gap-2 transition-colors shadow-lg shadow-white/10">
                    <Lock size={16} /> Lock
                  </button>
                  <button onClick={() => handleBulkAction("burn")} className="px-3 py-2 text-sm font-bold bg-orange-600 hover:bg-orange-700 text-white rounded-lg flex items-center gap-2 transition-colors shadow-lg shadow-orange-500/20">
                    <Flame size={16} /> Burn
                  </button>
                  <button onClick={() => handleBulkAction("archive")} className="px-3 py-2 text-sm font-bold bg-purple-600 hover:bg-purple-700 text-white rounded-lg flex items-center gap-2 transition-colors shadow-lg shadow-purple-500/20">
                    <Archive size={16} /> Archive
                  </button>
                  <button onClick={() => handleBulkAction("export")} className="px-3 py-2 text-sm font-bold bg-emerald-600 hover:bg-emerald-700 text-white rounded-lg flex items-center gap-2 transition-colors shadow-lg shadow-emerald-500/20">
                    <Download size={16} /> Export
                  </button>
                  <button onClick={() => handleBulkAction("delete")} className="px-3 py-2 text-sm font-bold bg-red-600 hover:bg-red-700 text-white rounded-lg flex items-center gap-2 transition-colors shadow-lg shadow-red-500/20">
                    <Trash size={16} /> Delete
                  </button>
                </div>
              </div>
            )}

            <div className="flex flex-col sm:flex-row justify-between items-start sm:items-center mb-4 px-2 gap-4">
              <label className="flex items-center gap-3 cursor-pointer group select-none">
                <div className={`w-5 h-5 rounded flex items-center justify-center border transition-colors ${selectedPads.length === filteredPads.length && filteredPads.length > 0 ? 'bg-white text-black border-white' : 'border-slate-600 bg-black/20 group-hover:border-white'}`}>
                  {selectedPads.length === filteredPads.length && filteredPads.length > 0 && <span className="text-black text-xs font-bold">✓</span>}
                </div>
                <input type="checkbox" className="hidden" checked={selectedPads.length === filteredPads.length && filteredPads.length > 0} onChange={toggleSelectAll} />
                <span className="text-sm font-medium text-slate-400 group-hover:text-slate-300 transition-colors">Select All ({filteredPads.length})</span>
              </label>

              <div className="flex items-center gap-3">
                <select 
                  value={filterMode} 
                  onChange={(e) => setFilterMode(e.target.value as any)}
                  className="bg-black/40 border border-white/10 rounded-xl px-3 py-1.5 text-sm text-slate-300 outline-none focus:border-white"
                >
                  <option value="all">All Types</option>
                  <option value="locked">Locked</option>
                  <option value="ghost">Ghost</option>
                  <option value="shadow">Shadow</option>
                  <option value="burn">Burn After Read</option>
                </select>

                <select 
                  value={sortMode} 
                  onChange={(e) => setSortMode(e.target.value as any)}
                  className="bg-black/40 border border-white/10 rounded-xl px-3 py-1.5 text-sm text-slate-300 outline-none focus:border-white"
                >
                  <option value="recent">Last Opened</option>
                  <option value="opens">Most Opens</option>
                  <option value="name">Name (A-Z)</option>
                </select>
              </div>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-6">
              {filteredPads.length === 0 && (
                <p className="text-gray-500 col-span-full text-center py-12 text-lg">No nodes found in current sector.</p>
              )}

              {filteredPads.map((pad) => (
                  <div
                  key={pad.name}
                  className={`bg-white/85 dark:bg-zinc-900/82 backdrop-blur-2xl border rounded-3xl p-6 shadow-lg hover:shadow-xl hover:-translate-y-1 transition-all duration-300 flex flex-col group relative overflow-hidden ${pad.isTrashed ? 'border-rose-500/40 bg-rose-500/5' : 'border-slate-900/10 dark:border-white/12'}`}
                >
                  {/* Glass highlight effect on hover */}
                  <div className="absolute inset-0 bg-gradient-to-b from-white/5 to-transparent opacity-0 group-hover:opacity-100 transition-opacity duration-500 pointer-events-none" />
                  
                  <div className="absolute top-4 left-4 z-10">
                    <label className="cursor-pointer group flex items-center justify-center w-6 h-6">
                      <div className={`w-5 h-5 rounded flex items-center justify-center border transition-colors ${selectedPads.includes(pad.name) ? 'bg-white text-black border-white' : 'border-slate-500 bg-black/40 opacity-0 group-hover:opacity-100'}`}>
                        {selectedPads.includes(pad.name) && <span className="text-black text-xs font-bold">✓</span>}
                      </div>
                      <input 
                        type="checkbox" 
                        className="hidden" 
                        checked={selectedPads.includes(pad.name)}
                        onChange={() => {
                          if (selectedPads.includes(pad.name)) {
                            setSelectedPads(prev => prev.filter(p => p !== pad.name));
                          } else {
                            setSelectedPads(prev => [...prev, pad.name]);
                          }
                        }}
                      />
                    </label>
                  </div>

                  <div className="flex items-start justify-between mb-4 pl-8">
                    <h2 className="text-xl font-extrabold break-all flex-1 pr-4 line-clamp-1">
                      {pad.name}
                    </h2>
                    <div className="flex flex-col gap-2 shrink-0">
                      {pad.locked && (
                        <span className="text-xs font-semibold bg-white/15 text-white px-2 py-1 rounded-md flex items-center gap-1 w-max border border-white/20">
                          <Lock size={12} /> Locked
                        </span>
                      )}
                      {pad.ghostMode && (
                        <span className="text-xs font-semibold bg-purple-500/20 text-purple-400 px-2 py-1 rounded-md flex items-center gap-1 w-max">
                          <Ghost size={12} /> Ghost
                        </span>
                      )}
                      {pad.shadowMode && (
                        <span className="text-xs font-semibold bg-white/15 text-white px-2 py-1 rounded-md flex items-center gap-1 w-max border border-white/20">
                          <EyeOff size={12} /> Shadow
                        </span>
                      )}
                      {pad.burnAfterRead && (
                        <span className="text-xs font-semibold bg-orange-500/20 text-orange-400 px-2 py-1 rounded-md flex items-center gap-1 w-max">
                          <Flame size={12} /> Burn
                        </span>
                      )}
                    </div>
                  </div>

                  <div className="text-xs text-gray-400 mb-4 flex flex-col gap-1">
                    {pad.lastOpened && <span>Last opened: {new Date(pad.lastOpened).toLocaleString()}</span>}
                    <span>Total opens: {pad.totalOpens}</span>
                  </div>

                  <div className="mt-auto pt-4 border-t border-slate-900/10 dark:border-white/10 flex flex-wrap gap-2">
                    {!pad.isTrashed ? (
                      <>
                        <button onClick={() => openPadPreview(pad.name)} className="p-2 rounded-xl bg-indigo-500/15 text-indigo-500 hover:bg-indigo-500/25 transition-colors border border-indigo-500/20" title="Quick View Content"><Eye size={18} /></button>
                        <button onClick={() => setSelectedAdminPad(pad)} className="p-2 rounded-xl bg-purple-500/15 text-purple-500 hover:bg-purple-500/25 transition-colors border border-purple-500/20" title="Admin Details"><MoreVertical size={18} /></button>
                        <button onClick={() => router.push(`/admin/edit/${pad.name}`)} className="p-2 rounded-xl bg-sky-500/15 text-sky-500 hover:bg-sky-500/25 transition-colors border border-sky-500/20" title="Edit Pad Content"><Pencil size={18} /></button>
                        <button onClick={() => managePad(pad.name)} className="p-2 rounded-xl bg-slate-900/5 dark:bg-white/10 hover:opacity-80 transition-colors border border-slate-900/10 dark:border-white/10" title="Open Pad"><ExternalLink size={18} /></button>
                        <button onClick={() => setHistoryPad(pad.name)} className="p-2 rounded-xl bg-emerald-500/15 text-emerald-500 hover:bg-emerald-500/25 transition-colors border border-emerald-500/20" title="Snapshots / Time Machine"><Clock size={18} /></button>
                        <button onClick={() => pad.locked ? unlockPad(pad.name) : lockPad(pad.name)} className="p-2 rounded-xl bg-slate-900/5 dark:bg-white/10 hover:opacity-80 transition-colors border border-slate-900/10 dark:border-white/10" title="Lock/Unlock"><Lock size={18} /></button>
                        <button onClick={() => selfDeleteControls(pad.name)} className="p-2 rounded-xl bg-amber-500/15 text-amber-500 hover:bg-amber-500/25 transition-colors border border-amber-500/20" title="Self Delete"><Clock size={18} /></button>
                        <button onClick={() => deletePad(pad.name, false)} className="p-2 rounded-xl bg-rose-500/15 text-rose-500 hover:bg-rose-500/25 transition-colors ml-auto border border-rose-500/20" title="Move to Trash"><Trash size={18} /></button>
                      </>
                    ) : (
                      <>
                        <button onClick={() => setSelectedAdminPad(pad)} className="p-2 rounded-xl bg-purple-500/20 text-purple-400 hover:bg-purple-500/40 transition-colors border border-purple-500/20 mr-2" title="Admin Details"><MoreVertical size={20} /></button>
                        <button onClick={() => restorePad(pad.name)} className="flex items-center gap-2 px-4 py-2 rounded-xl bg-green-500/20 text-green-400 hover:bg-green-500/40 transition-colors border border-green-500/20" title="Restore Pad">
                          <RefreshCw size={18} /> Restore
                        </button>
                        <button onClick={() => deletePad(pad.name, true)} className="flex items-center gap-2 px-4 py-2 rounded-xl bg-red-600 text-white hover:bg-red-700 transition-colors ml-auto border border-red-500" title="Delete Forever">
                          <Trash size={18} /> Forever
                        </button>
                      </>
                    )}
                  </div>
                </div>
              ))}
            </div>
          </div>
        )}
      </main>
      {historyPad && (
        <VersionHistory 
          slug={historyPad} 
          currentText="" 
          onClose={() => setHistoryPad(null)} 
          onRestore={async (text) => {
            await setDoc(doc(db, "notes", historyPad), { content: text, updatedAt: new Date() });
            toast("Pad restored to previous snapshot", "success");
          }} 
        />
      )}
      {previewPad && (
        <div
          className="fixed inset-0 z-50 bg-black/60 backdrop-blur-sm flex items-center justify-center p-4"
          onClick={() => setPreviewPad(null)}
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-2xl rounded-3xl bg-white/92 dark:bg-zinc-900/92 backdrop-blur-2xl border border-slate-900/12 dark:border-white/15 shadow-2xl overflow-hidden flex flex-col max-h-[82vh]"
          >
            <div className="px-5 py-4 border-b border-slate-900/10 dark:border-white/10 flex items-center justify-between gap-3">
              <div className="min-w-0">
                <h3 className="text-base font-extrabold truncate">#{previewPad.name}</h3>
                <p className="text-xs text-slate-500 dark:text-zinc-400">Direct Admin Pad Preview</p>
              </div>
              <div className="flex items-center gap-2 shrink-0">
                <button
                  onClick={() => {
                    navigator.clipboard.writeText(previewPad.content);
                    toast("Copied pad content!", "success");
                  }}
                  className="px-3 py-1.5 rounded-xl bg-slate-900/5 dark:bg-white/10 text-xs font-bold flex items-center gap-1"
                >
                  <Copy size={13} /> Copy
                </button>
                <button
                  onClick={() => router.push(`/admin/edit/${previewPad.name}`)}
                  className="px-3 py-1.5 rounded-xl bg-emerald-500 text-white text-xs font-bold flex items-center gap-1"
                >
                  <Pencil size={13} /> Edit
                </button>
                <button
                  onClick={() => setPreviewPad(null)}
                  className="p-1.5 rounded-full bg-slate-900/5 dark:bg-white/10"
                >
                  <X size={15} />
                </button>
              </div>
            </div>
            <div className="p-5 overflow-y-auto flex-1">
              {previewPad.loading ? (
                <p className="text-sm text-slate-500 animate-pulse">Loading pad content...</p>
              ) : previewPad.content ? (
                <pre className="text-sm font-mono whitespace-pre-wrap break-words leading-relaxed">
                  {previewPad.content}
                </pre>
              ) : (
                <p className="text-sm italic text-slate-500">This pad currently has no text content (it may contain files only).</p>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
    </ErrorBoundary>
  );
}