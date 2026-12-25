"use client";

import { useEffect, useRef, useState } from "react";
import { useParams, useRouter } from "next/navigation";
import { doc, onSnapshot, setDoc, getDoc, deleteDoc } from "firebase/firestore";
import { FileText, Search, Shield, Clock, Unlock, Lock, EyeOff, Save, Key, User, ArrowLeft, Trash, Eye, Ghost, Settings, ChevronLeft, Play, X, Share2, UploadCloud, Sun, Moon, Copy, CheckSquare, Clipboard, ChevronDown, FileCode, Columns2, Wand2, Maximize2, Minimize2 } from "lucide-react";
import { db } from "@/lib/firebase";
import ThemeToggle from "@/components/ThemeToggle";
import PadFiles from "@/components/PadFiles";
import { usePrompt } from "@/hooks/usePrompt";
import { useToast } from "@/hooks/useToast";
import PromptModal from "@/components/ui/PromptModal";
import CommandPalette from "@/components/ui/CommandPalette";
import CollaborativeEditor, { CollaborativeEditorHandle } from "@/components/CollaborativeEditor";
import ErrorBoundary from "@/components/ErrorBoundary";
import { useAppStore } from "@/lib/store";

import { useWorkspaceStore } from "@/lib/workspaceStore";
import TabBar from "@/components/TabBar";
import ShareModal from "@/components/ui/ShareModal";
import SecurityModal from "@/components/ui/SecurityModal";
import ExportModal from "@/components/ui/ExportModal";


import { logAccessEvent } from "@/lib/accessLogger";
import { QRCodeSVG } from "qrcode.react";
import PadXLogo from "@/components/ui/PadXLogo";

export default function NotePage() {
  const params = useParams();
  const router = useRouter();
  const slug = params.slug as string;

  const [localText, setLocalText] = useState("");
  const [wordCount, setWordCount] = useState(0);
  const [charCount, setCharCount] = useState(0);
  const [activeUsers, setActiveUsers] = useState<any[]>([]);
  const [isTypingActive, setIsTypingActive] = useState(false);
  const [connectionStatus, setConnectionStatus] = useState<"Synced" | "Saving..." | "Connecting..." | "Offline" | "Sync Error">("Connecting...");
  const [isShareModalOpen, setIsShareModalOpen] = useState(false);
  const [isSecurityModalOpen, setIsSecurityModalOpen] = useState(false);
  const [isExportModalOpen, setIsExportModalOpen] = useState(false);
  
  const [settingsData, setSettingsData] = useState<any>({});
  const { editorTheme, setEditorTheme } = useAppStore();

  const editorHandleRef = useRef<CollaborativeEditorHandle>(null);
  const [activeLanguage, setActiveLanguage] = useState("plaintext");
  const [isLangMenuOpen, setIsLangMenuOpen] = useState(false);
  const [isToolsMenuOpen, setIsToolsMenuOpen] = useState(false);

  const LANGUAGES = [
    { id: "plaintext", label: "Plain Text" },
    { id: "javascript", label: "JavaScript" },
    { id: "typescript", label: "TypeScript" },
    { id: "python", label: "Python" },
    { id: "html", label: "HTML" },
    { id: "css", label: "CSS" },
    { id: "json", label: "JSON" },
    { id: "markdown", label: "Markdown" },
    { id: "sql", label: "SQL" },
  ];

  const { addRecentPad } = useWorkspaceStore();

  useEffect(() => {
    addRecentPad(slug);
  }, [slug, addRecentPad]);

  useEffect(() => {
    const unsub = onSnapshot(doc(db, "padSettings", slug), (snap) => {
      if (snap.exists()) {
        const d = snap.data();
        setSettingsData(d);
        setIsReadOnly(!!d.readOnly);
        setDeleteAtDate(d.selfDelete && d.deleteAt ? d.deleteAt : null);
      }
    });
    return () => unsub();
  }, [slug]);
  const [loaded, setLoaded] = useState(false);
  const [initialLoadComplete, setInitialLoadComplete] = useState(false);
  const [isDecoyMode, setIsDecoyMode] = useState(false);
  const [unlockDate, setUnlockDate] = useState<string | null>(null);
  const [deleteAtDate, setDeleteAtDate] = useState<string | null>(null);
  const [isBurned, setIsBurned] = useState(false);
  const [isReadOnly, setIsReadOnly] = useState(false);
  const [showPalette, setShowPalette] = useState(false);
  const [distractionFree, setDistractionFree] = useState(false);
  const [activeTab, setActiveTab] = useState<"notes" | "files" | "split">("notes");
  const [lastSingleTab, setLastSingleTab] = useState<"notes" | "files">("notes");
  const [codeOutput, setCodeOutput] = useState<{ text: string; error?: boolean } | null>(null);
  const [runningCode, setRunningCode] = useState(false);
  const prefsLoadedRef = useRef(false);

  // Restore saved view & syntax preferences
  useEffect(() => {
    try {
      const savedView = localStorage.getItem("padx_pref_view_mode");
      if (savedView === "notes" || savedView === "files" || savedView === "split") {
        setActiveTab(savedView);
      }
      const savedSingle = localStorage.getItem("padx_pref_last_single_tab");
      if (savedSingle === "notes" || savedSingle === "files") {
        setLastSingleTab(savedSingle);
      }
      const savedLang = localStorage.getItem("padx_pref_language");
      if (savedLang) setActiveLanguage(savedLang);
    } catch {}
    prefsLoadedRef.current = true;
  }, []);

  useEffect(() => {
    if (!prefsLoadedRef.current) return;
    try {
      localStorage.setItem("padx_pref_view_mode", activeTab);
      if (activeTab === "notes" || activeTab === "files") {
        setLastSingleTab(activeTab);
        localStorage.setItem("padx_pref_last_single_tab", activeTab);
      }
    } catch {}
  }, [activeTab]);

  useEffect(() => {
    if (!prefsLoadedRef.current) return;
    try { localStorage.setItem("padx_pref_language", activeLanguage); } catch {}
  }, [activeLanguage]);

  const padType = settingsData.type || 'text';

  const textRef = useRef(localText);
  useEffect(() => {
    textRef.current = localText;
  }, [localText]);

  useEffect(() => {
    const handleUnload = () => {
      if (isBurned || isDecoyMode || !textRef.current) return;
      const id = Date.now().toString();
      const content = textRef.current;
      import("firebase/firestore").then(({ setDoc, doc }) => {
        setDoc(doc(db, "padVersions", slug as string, "snapshots", id), {
          text: content,
          createdAt: new Date().toISOString(),
          autoSaved: true
        }).catch(console.error);
      });
    };
    window.addEventListener("beforeunload", handleUnload);
    return () => window.removeEventListener("beforeunload", handleUnload);
  }, [slug, isBurned, isDecoyMode]);

  useEffect(() => {
    const handleOnline = () => setConnectionStatus("Connecting...");
    const handleOffline = () => setConnectionStatus("Offline");
    
    window.addEventListener("online", handleOnline);
    window.addEventListener("offline", handleOffline);
    
    if (navigator.onLine) {
      // Simulate connecting briefly then synced
      setConnectionStatus("Connecting...");
      const timer = setTimeout(() => setConnectionStatus("Synced"), 1500);
      return () => {
        clearTimeout(timer);
        window.removeEventListener("online", handleOnline);
        window.removeEventListener("offline", handleOffline);
      };
    } else {
      setConnectionStatus("Offline");
    }

    return () => {
      window.removeEventListener("online", handleOnline);
      window.removeEventListener("offline", handleOffline);
    };
  }, []);

  const { prompt, confirm, alert: promptAlert, isOpen, config, handleClose } = usePrompt();
  const { toast } = useToast();

  useEffect(() => {
    const loadPad = async () => {
      // Check if this slug is a custom friendly alias
      try {
        const aliasSnap = await getDoc(doc(db, "padSettings", `alias_${slug.toLowerCase()}`));
        if (aliasSnap.exists() && aliasSnap.data()?.targetSlug) {
          router.replace(`/${aliasSnap.data().targetSlug}`);
          return;
        }
      } catch {}

      const settingsRef = doc(db, "padSettings", slug);
      const [adminRes, settingsSnap] = await Promise.all([
        fetch('/api/admin/heartbeat', { method: 'POST' }).catch(() => null),
        getDoc(settingsRef).catch(() => null)
      ]);
      const isAdmin = !!(adminRes && adminRes.ok);

      if (settingsSnap && settingsSnap.exists()) {
        const settings = settingsSnap.data();
        setSettingsData(settings);

        if (settings.isTrashed) {
          router.push("/");
          return;
        }

        if (settings.timeLocked && settings.unlockAt) {
          try {
            const accessRes = await fetch(`/api/pad/${slug}/access`);
            const accessData = await accessRes.json();
            if (!accessData.accessible && accessData.timeLocked) {
              setUnlockDate(accessData.unlockAt);
              setLoaded(true);
              return;
            }
          } catch (e) {}
        }

        if (settings.shadowMode && !isAdmin) {
          const searchParams = new URLSearchParams(window.location.search);
          if (searchParams.get("shadow") !== settings.shadowKey) {
            router.push("/");
            return;
          }
        }

        const currentOpens = settings.totalOpens || 0;
        await setDoc(settingsRef, {
          ...settings,
          lastOpened: new Date().toISOString(),
          totalOpens: currentOpens + 1
        });

        if (settings.burnAfterRead && currentOpens >= 1) {
          const noteSnap = await getDoc(doc(db, "notes", slug));
          if (noteSnap.exists()) setLocalText(noteSnap.data().content || "");
          
          const { collection, query, where, getDocs } = await import("firebase/firestore");
          const q = query(collection(db, "files"), where("padId", "==", slug));
          const filesSnap = await getDocs(q);
          for (const fileDoc of filesSnap.docs) {
            const fileData = fileDoc.data();
            if (fileData.chunkCount) {
              for (let i = 0; i < fileData.chunkCount; i++) {
                await deleteDoc(doc(db, "files", fileData.fileId, "chunks", i.toString()));
              }
            }
            await deleteDoc(fileDoc.ref);
          }

          await deleteDoc(doc(db, "notes", slug));
          await deleteDoc(doc(db, "padSettings", slug));
          setIsBurned(true);
          setLoaded(true);
          setInitialLoadComplete(true);
          return;
        }

        if (settings.selfDelete && settings.deleteAt) {
          if (new Date() >= new Date(settings.deleteAt)) {
            const { collection, query, where, getDocs } = await import("firebase/firestore");
            const q = query(collection(db, "files"), where("padId", "==", slug));
            const filesSnap = await getDocs(q);
            for (const fileDoc of filesSnap.docs) {
              const fileData = fileDoc.data();
              if (fileData.chunkCount) {
                for (let i = 0; i < fileData.chunkCount; i++) {
                  await deleteDoc(doc(db, "files", fileData.fileId, "chunks", i.toString()));
                }
              }
              await deleteDoc(fileDoc.ref);
            }

            await deleteDoc(doc(db, "notes", slug));
            await deleteDoc(doc(db, "padSettings", slug));
            router.push("/");
            return;
          } else {
            setDeleteAtDate(settings.deleteAt);
          }
        }

        if (settings.locked) {
          const unlocked = sessionStorage.getItem(`unlocked-${slug}`);
          const decoyUnlocked = sessionStorage.getItem(`decoy-unlocked-${slug}`);

          if (!unlocked && !decoyUnlocked && !isAdmin) {
            router.push(`/locked/${slug}`);
            return;
          }

          if (decoyUnlocked) {
            setIsDecoyMode(true);
            setLoaded(true);
            setInitialLoadComplete(true);
            return;
          }
        }

        if (settings.readOnly) {
          const { auth } = await import('@/lib/firebase');
          if (settings.ownerId && settings.ownerId === auth?.currentUser?.uid) {
            setIsReadOnly(false); // Owner bypasses read-only mode
          } else {
            setIsReadOnly(true);
          }
        }
      }

      logAccessEvent('pad_viewed', slug);
      setLoaded(true);
      setInitialLoadComplete(true);
    };

    loadPad();
  }, [slug, router]);


  const [timeLeft, setTimeLeft] = useState<string>("");
  useEffect(() => {
    if (!deleteAtDate) return;
    const interval = setInterval(() => {
      const now = new Date().getTime();
      const end = new Date(deleteAtDate).getTime();
      const distance = end - now;
      if (distance < 0) {
        clearInterval(interval);
        router.push("/");
        return;
      }
      const h = Math.floor((distance % (1000 * 60 * 60 * 24)) / (1000 * 60 * 60));
      const m = Math.floor((distance % (1000 * 60 * 60)) / (1000 * 60));
      const s = Math.floor((distance % (1000 * 60)) / 1000);
      setTimeLeft(`${h}h ${m}m ${s}s`);
    }, 1000);
    return () => clearInterval(interval);
  }, [deleteAtDate, router]);

  const handleSwitchPad = async () => {
    const newPad = await prompt({
      title: "Jump to Pad",
      message: "Enter the code/name of the pad you want to jump to:",
      defaultValue: ""
    });
    if (newPad && newPad.trim() !== "") {
      router.push(`/${newPad.trim()}`);
    }
  };



  useEffect(() => {
    const handleShortcuts = async (e: KeyboardEvent) => {
      // Tab Switching
      if (e.altKey && e.key === "1") {
        e.preventDefault();
        setActiveTab("notes");
      }
      if (e.altKey && e.key === "2") {
        e.preventDefault();
        setActiveTab("files");
      }

      // Switch Pad
      if (e.ctrlKey && !e.shiftKey && e.key.toLowerCase() === "k") {
        e.preventDefault();
        handleSwitchPad();
      }

      // Copy Link
      if (e.ctrlKey && !e.shiftKey && e.key.toLowerCase() === "d") {
        e.preventDefault();
        navigator.clipboard.writeText(window.location.href);
        toast("Pad link copied to clipboard!", "success");
      }

      // Distraction-Free Mode
      if (e.ctrlKey && e.shiftKey && e.key.toLowerCase() === "f") {
        e.preventDefault();
        setDistractionFree(prev => !prev);
      }

      // Toggle Theme
      if (e.ctrlKey && e.shiftKey && e.key.toLowerCase() === "l") {
        e.preventDefault();
        const root = document.documentElement;
        if (root.classList.contains("dark")) {
          root.classList.remove("dark");
          localStorage.setItem("theme", "light");
        } else {
          root.classList.add("dark");
          localStorage.setItem("theme", "dark");
        }
      }
      
      // Save
      if (e.ctrlKey && !e.shiftKey && e.key.toLowerCase() === "s") {
        e.preventDefault();
        if (isBurned) return;

        setConnectionStatus("Saving...");

        try {
          if (isDecoyMode) {
            const settingsSnap = await getDoc(doc(db, "padSettings", slug));
            if (settingsSnap.exists()) {
              await setDoc(doc(db, "padSettings", slug), {
                ...settingsSnap.data(),
                decoyContent: localText
              });
            }
          } else {
            await setDoc(doc(db, "notes", slug), {
              content: localText,
              updatedAt: new Date().toISOString(),
            });
            const settingsSnap = await getDoc(doc(db, "padSettings", slug));
            if (settingsSnap.exists() && settingsSnap.data().webhookUrl) {
               fetch(settingsSnap.data().webhookUrl, {
                 method: 'POST',
                 headers: { 'Content-Type': 'application/json' },
                 body: JSON.stringify({ pad: slug, event: 'saved', content: localText, timestamp: new Date().toISOString() })
               }).catch(console.error);
            }
          }
          setConnectionStatus("Synced");
          toast("Note saved successfully", "success");
        } catch {
          setConnectionStatus("Sync Error");
          toast("Failed to save note", "error");
        }
      }

      if (e.ctrlKey && e.code === "Space") {
        e.preventDefault();
        setShowPalette(true);
      }

      if (e.ctrlKey && e.key.toLowerCase() === "d") {
        e.preventDefault();
        navigator.clipboard.writeText(localText);
        toast("Copied to clipboard", "success");
      }


      if (e.ctrlKey && e.key.toLowerCase() === "l") {
        e.preventDefault();
        const password = await prompt({ title: "Lock Pad", placeholder: "Set a secure password..." });
        if (!password) return;

        const snap = await getDoc(doc(db, "padSettings", slug));
        await setDoc(doc(db, "padSettings", slug), {
          ...(snap.exists() ? snap.data() : {}),
          locked: true,
          password,
        });
        await promptAlert({ title: "Success", message: "Pad locked successfully." });
      }

      if (e.ctrlKey && e.key.toLowerCase() === "x" && !e.shiftKey) {
        e.preventDefault();
        const minutes = await prompt({ title: "Self Destruct", placeholder: "Minutes until deletion..." });
        if (!minutes || isNaN(Number(minutes))) return;

        const deleteAt = new Date(Date.now() + Number(minutes) * 60000);
        const snap = await getDoc(doc(db, "padSettings", slug));

        await setDoc(doc(db, "padSettings", slug), {
          ...(snap.exists() ? snap.data() : {}),
          selfDelete: true,
          deleteAt: deleteAt.toISOString(),
        });
        await promptAlert({ title: "Timer Set", message: `Pad will self-delete in ${minutes} minutes.` });
      }

      if (e.ctrlKey && e.shiftKey && e.key.toLowerCase() === "w") {
        e.preventDefault();
        const snap = await getDoc(doc(db, "padSettings", slug));
        const data = snap.exists() ? snap.data() : {};
        if (data.timeLocked) {
          await setDoc(doc(db, "padSettings", slug), { ...data, timeLocked: false, unlockAt: "" });
          await promptAlert({ title: "Unlocked", message: "Time lock removed." });
        } else {
          const hours = await prompt({ title: "Time Lock", placeholder: "Lock for how many hours?" });
          if (!hours || isNaN(Number(hours))) return;
          const unlockAt = new Date(Date.now() + Number(hours) * 3600000).toISOString();
          await setDoc(doc(db, "padSettings", slug), { ...data, timeLocked: true, unlockAt });
          await promptAlert({ title: "Locked", message: `Time lock set for ${hours} hours.` });
        }
      }

      if (e.ctrlKey && e.shiftKey && e.key.toLowerCase() === "p") {
        e.preventDefault();
        const snap = await getDoc(doc(db, "padSettings", slug));
        const decoyPassword = await prompt({ title: "Decoy Setup (1/2)", placeholder: "Enter decoy password:" });
        if (!decoyPassword) return;
        const decoyContent = await prompt({ title: "Decoy Setup (2/2)", placeholder: "Enter fake content to show:" });
        await setDoc(doc(db, "padSettings", slug), {
          ...(snap.exists() ? snap.data() : {}),
          decoyPassword,
          decoyContent
        });
        await promptAlert({ title: "Decoy Active", message: "Decoy password and content set." });
      }

      if (e.ctrlKey && e.shiftKey && e.key.toLowerCase() === "g") {
        e.preventDefault();
        const snap = await getDoc(doc(db, "padSettings", slug));
        const data = snap.exists() ? snap.data() : {};
        await setDoc(doc(db, "padSettings", slug), { ...data, ghostMode: !data.ghostMode });
        await promptAlert({ title: "Ghost Mode", message: data.ghostMode ? "Ghost mode disabled." : "Ghost mode enabled." });
      }

      if (e.ctrlKey && e.shiftKey && e.key.toLowerCase() === "h") {
        e.preventDefault();
        const snap = await getDoc(doc(db, "padSettings", slug));
        const data = snap.exists() ? snap.data() : {};
        if (data.shadowMode) {
          await setDoc(doc(db, "padSettings", slug), { ...data, shadowMode: false, shadowKey: "" });
          await promptAlert({ title: "Shadow Mode", message: "Shadow mode disabled." });
        } else {
          const key = await prompt({ title: "Shadow Mode", placeholder: "Enter secret shadow key:" });
          if (!key) return;
          await setDoc(doc(db, "padSettings", slug), { ...data, shadowMode: true, shadowKey: key });
          await promptAlert({ title: "Shadow Mode", message: "Shadow mode enabled. Access via ?shadow=" + key });
        }
      }

      if (e.ctrlKey && e.shiftKey && e.key.toLowerCase() === "b") {
        e.preventDefault();
        const snap = await getDoc(doc(db, "padSettings", slug));
        const data = snap.exists() ? snap.data() : {};
        await setDoc(doc(db, "padSettings", slug), { ...data, burnAfterRead: !data.burnAfterRead });
        await promptAlert({ title: "Burn After Read", message: data.burnAfterRead ? "Burn After Read disabled." : "Burn After Read enabled." });
      }

      if (e.ctrlKey && e.shiftKey && e.key.toLowerCase() === "u") {
        e.preventDefault();
        const id = Math.random().toString(36).substring(2, 10);
        await setDoc(doc(db, "oneTimeLinks", id), {
          padName: slug,
          used: false,
          createdAt: new Date().toISOString()
        });
        const url = `${window.location.origin}/o/${id}`;
        navigator.clipboard.writeText(url);
        toast("One-time link copied to clipboard!", "success");
      }

      if (e.ctrlKey && e.shiftKey && e.key.toLowerCase() === "m") {
        e.preventDefault();
        const confirmTrash = await confirm({ title: "Move to Trash", message: "Move this pad to trash?" });
        if (!confirmTrash) return;
        const snap = await getDoc(doc(db, "padSettings", slug));
        await setDoc(doc(db, "padSettings", slug), {
          ...(snap.exists() ? snap.data() : {}),
          isTrashed: true,
          deletedAt: new Date().toISOString()
        });
        router.push("/");
      }
    };

    window.addEventListener("keydown", handleShortcuts);
    return () => window.removeEventListener("keydown", handleShortcuts);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [localText, router, slug, isDecoyMode, isBurned]);

  if (unlockDate) {
    return (
      <div className="min-h-screen bg-background text-foreground flex flex-col items-center justify-center font-sans p-6 text-center transition-colors duration-300">
        <ThemeToggle />
        <h1 className="text-4xl font-extrabold mb-4 mt-8">Time Locked ⏳</h1>
        <p className="text-xl text-gray-500 dark:text-gray-400">
          This pad will unlock on {new Date(unlockDate).toLocaleString()}
        </p>
        <button
          onClick={() => router.push("/")}
          className="mt-8 px-6 py-3 rounded-full bg-black text-white dark:bg-white dark:text-black font-semibold hover:opacity-90"
        >
          Return Home
        </button>
      </div>
    );
  }

  return (
    <ErrorBoundary>
    <div className="min-h-screen w-full bg-transparent text-foreground flex flex-col items-center font-sans relative overflow-x-hidden">
      <PromptModal isOpen={isOpen} config={config} onClose={handleClose} />
      <CommandPalette isOpen={showPalette} onClose={() => setShowPalette(false)} currentSlug={slug} />
      {!distractionFree && <TabBar currentSlug={slug} />}
      {isBurned && (
        <div className="w-full bg-red-600/90 backdrop-blur-md text-white py-2.5 text-center text-sm font-semibold z-50 shadow-lg border-b border-red-500/30">
          🔥 Burn After Read active: This pad has been deleted from the server. It will vanish forever when you leave this page.
        </div>
      )}
      {!distractionFree && (
      <header className="w-full max-w-[1400px] flex items-center justify-between p-4 sm:p-8 mb-2">
        <div className="flex items-center gap-2">
          <button 
            onClick={() => router.push("/")}
            className="p-2 -ml-2 rounded-full glass-clear hover:glass-frosted border border-white/10 transition-colors"
            title="Back to Home"
          >
            <ChevronLeft size={22} />
          </button>
          <button
            onClick={() => router.push("/")}
            className="cursor-pointer hover:opacity-80 transition-opacity flex items-center"
            title="PadX Home"
          >
            <PadXLogo size="md" />
          </button>
        </div>
        <div className="flex items-center gap-2.5 sm:gap-3.5">
          {activeUsers.length > 0 && (
            <div className="flex items-center -space-x-2 mr-2">
              {activeUsers.map((user, i) => (
                <div 
                  key={i} 
                  className="w-8 h-8 rounded-full border-2 border-slate-900 flex items-center justify-center text-xs font-bold shadow-sm"
                  style={{ backgroundColor: user.color || '#ffffff', color: '#000000' }}
                  title={user.name}
                >
                  {user.name ? user.name.charAt(0).toUpperCase() : 'G'}
                </div>
              ))}
            </div>
          )}
          <button 
            onClick={handleSwitchPad}
            className="flex items-center gap-2 px-3 py-1.5 rounded-full glass-clear hover:glass-frosted text-sm font-semibold text-foreground/70 hover:text-foreground transition-all border border-white/10 dark:border-white/10 border-black/10 shadow-sm"
            title="Switch Pad (Ctrl+K)"
          >
            <Search size={15} />
            <span className="hidden sm:inline">Switch Pad</span>
          </button>
          <button
            onClick={() => setIsSecurityModalOpen(true)}
            className="p-2 rounded-full glass-clear hover:glass-frosted text-foreground/70 hover:text-foreground border border-white/10 dark:border-white/10 border-black/10 transition-colors"
            title="Advanced Security"
          >
            <Shield size={17} />
          </button>
          
          {deleteAtDate && timeLeft && (
            <div className="flex items-center gap-1.5 px-3 py-1.5 rounded-full bg-red-500/15 border border-red-500/30 text-red-400 text-sm font-semibold animate-pulse" title="Time until self-destruct">
              <Clock size={15} />
              {timeLeft}
            </div>
          )}

          <button
            onClick={() => setIsShareModalOpen(true)}
            className="p-2 rounded-full glass-clear hover:glass-frosted text-foreground/70 hover:text-foreground border border-white/10 dark:border-white/10 border-black/10 transition-colors"
            title="Share Pad"
          >
            <Share2 size={17} />
          </button>
          <span className={`hidden sm:flex text-xs font-semibold px-3 py-1.5 rounded-full items-center gap-2 border ${
            connectionStatus === 'Synced' 
              ? 'glass-clear border-emerald-500/30 text-emerald-700 dark:text-emerald-400' 
              : connectionStatus === 'Saving...' 
              ? 'glass-clear border-yellow-500/30 text-yellow-700 dark:text-yellow-400' 
              : connectionStatus === 'Connecting...' 
              ? 'glass-clear border-orange-500/30 text-orange-600 dark:text-orange-400' 
              : 'glass-clear border-red-500/30 text-red-600 dark:text-red-400'
          }`}>
            <span className="relative flex h-2 w-2">
              {(connectionStatus === "Synced" || connectionStatus === "Saving..." || connectionStatus === "Connecting...") && (
                <span className={`animate-ping absolute inline-flex h-full w-full rounded-full opacity-75 ${
                  connectionStatus === "Synced" ? "bg-emerald-500" : connectionStatus === "Saving..." ? "bg-yellow-500" : "bg-orange-500"
                }`} />
              )}
              <span className={`relative inline-flex rounded-full h-2 w-2 ${
                isBurned || connectionStatus === "Offline" || connectionStatus === "Sync Error"
                  ? "bg-red-500"
                  : connectionStatus === "Synced"
                  ? "bg-emerald-500"
                  : connectionStatus === "Saving..."
                  ? "bg-yellow-500"
                  : "bg-orange-500"
              }`} />
            </span>
            <span>{isBurned ? "Burned" : connectionStatus}</span>
          </span>
          {/* Independent Editor Canvas Theme Toggle */}
          <button
            onClick={() => setEditorTheme(editorTheme === 'dark' ? 'light' : 'dark')}
            className={`p-2 rounded-full transition-all border ${
              editorTheme === 'light'
                ? 'bg-white text-black border-slate-300 shadow-sm hover:bg-slate-100'
                : 'glass-clear text-foreground/70 hover:text-foreground border-white/10 hover:bg-white/10'
            }`}
            title={`Canvas: ${editorTheme === 'light' ? 'Light Canvas' : 'Dark Canvas'} (Click to toggle)`}
          >
            {editorTheme === 'light' ? <Sun size={17} className="text-amber-500" /> : <Moon size={17} />}
          </button>
          <ThemeToggle />
        </div>
      </header>
      )}

      <main className="w-full max-w-[1400px] px-4 sm:px-8 flex-1 flex flex-col mx-auto">
        {!distractionFree && (
        <div className="flex flex-col sm:flex-row sm:items-center justify-between mb-6 sm:mb-8 gap-4">
          <div className="flex items-center gap-2.5">
            <h2 className="text-3xl sm:text-4xl font-extrabold tracking-tight text-foreground flex items-center gap-2">
              <span className="text-foreground/50 font-mono">#</span> {slug} {isDecoyMode && <span className="text-sm font-normal text-foreground/50">(Decoy)</span>}
            </h2>
            <button
              onClick={async () => {
                const alias = await prompt({
                  title: "Create Custom Friendly Link",
                  placeholder: "e.g. my-notes (letters, numbers, hyphens)",
                });
                if (!alias) return;
                const clean = alias.trim().toLowerCase().replace(/[^a-z0-9-_]/g, "-");
                if (!clean) return;
                await setDoc(doc(db, "padSettings", `alias_${clean}`), {
                  targetSlug: slug,
                  isAlias: true,
                  createdAt: new Date().toISOString(),
                });
                const url = `${window.location.origin}/${clean}`;
                navigator.clipboard.writeText(url).catch(() => {});
                toast(`Alias /${clean} created & copied!`, "success");
              }}
              className="px-2.5 py-1 rounded-xl glass-clear hover:glass-frosted border border-slate-300/70 dark:border-white/10 text-[11px] font-semibold text-foreground/70 hover:text-foreground transition-all"
              title="Create a memorable custom link alias for this pad"
            >
              + Alias
            </button>
          </div>
          {/* Glassmorphic Responsive Tabs Navigation */}
          <div className="flex glass-clear p-1.5 rounded-2xl w-full sm:w-max overflow-x-auto scrollbar-hide border border-white/10 dark:border-white/10 border-black/10 shadow-inner">
            <button
              onClick={() => setActiveTab("notes")}
              className={`flex-1 sm:flex-none min-w-[85px] px-6 py-2 rounded-xl font-semibold text-sm transition-all flex items-center justify-center gap-2 border ${
                activeTab === 'notes' 
                  ? 'glass-frosted text-foreground border-foreground/20 shadow-md' 
                  : 'text-foreground/60 hover:text-foreground border-transparent hover:glass-clear'
              }`}
              title="Notes (Alt+1)"
            >
              Notes
            </button>
            <button
              onClick={() => setActiveTab("files")}
              className={`flex-1 sm:flex-none min-w-[85px] px-6 py-2 rounded-xl font-semibold text-sm transition-all flex items-center justify-center gap-2 border ${
                activeTab === 'files' 
                  ? 'glass-frosted text-foreground border-foreground/20 shadow-md' 
                  : 'text-foreground/60 hover:text-foreground border-transparent hover:glass-clear'
              }`}
              title="Files (Alt+2)"
            >
              Files
            </button>
            <button
              onClick={() => setActiveTab(activeTab === "split" ? lastSingleTab : "split")}
              className={`hidden lg:flex flex-none px-4 py-2 rounded-xl font-semibold text-sm transition-all items-center justify-center gap-2 border ${
                activeTab === 'split'
                  ? 'glass-frosted text-foreground border-foreground/20 shadow-md'
                  : 'text-foreground/60 hover:text-foreground border-transparent hover:glass-clear'
              }`}
              title="Toggle Side-by-Side Split View (Notes + Files)"
            >
              <Columns2 size={15} />
              <span>Split</span>
            </button>
            <div className="hidden sm:block border-l border-white/10 dark:border-white/10 border-black/10 mx-1"></div>
            <button
              onClick={() => setIsExportModalOpen(true)}
              className="flex-1 sm:flex-none min-w-[85px] px-6 py-2 rounded-xl font-semibold text-sm transition-all flex items-center justify-center gap-2 text-foreground/60 hover:text-foreground border border-transparent hover:glass-clear"
            >
              Export
            </button>
          </div>
        </div>
        )}

        <div className={`flex-1 w-full grid grid-rows-1 mb-8 ${
          activeTab === 'split' ? 'grid-cols-1 lg:grid-cols-2 gap-6 items-start' : 'grid-cols-1'
        }`}>
          {/* Notes Tab */}
          <div className={`col-start-1 row-start-1 w-full flex flex-col min-h-[620px] rounded-3xl p-6 sm:p-10 transition-all duration-300 relative overflow-hidden ${
            editorTheme === 'light'
              ? 'bg-white text-slate-900 border border-slate-300 shadow-[0_25px_80px_rgba(0,0,0,0.1)]'
              : 'bg-[#070b14] text-white border border-white/20 shadow-[0_25px_80px_rgba(0,0,0,0.6)]'
          } ${activeTab === 'notes' || activeTab === 'split' ? 'opacity-100 z-10' : 'opacity-0 pointer-events-none z-0'}`}>

            {/* Quick Actions Header above the editor */}
            <div className={`flex flex-wrap items-center justify-between pb-3.5 mb-4 border-b gap-3 shrink-0 ${
              editorTheme === 'light' ? 'border-slate-200' : 'border-white/10'
            }`}>
              <div className="flex flex-wrap items-center gap-2">
                {/* Independent Editor Theme Switcher */}
                <button
                  onClick={() => setEditorTheme(editorTheme === 'dark' ? 'light' : 'dark')}
                  className={`flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-semibold transition-all border shadow-sm ${
                    editorTheme === 'light'
                      ? 'bg-slate-100 text-slate-900 border-slate-300 hover:bg-slate-200'
                      : 'glass-clear text-white border-white/20 hover:bg-white/10'
                  }`}
                  title="Toggle Editor Canvas Theme (Dark / Light)"
                >
                  {editorTheme === 'light' ? <Sun size={14} className="text-amber-500" /> : <Moon size={14} className="text-white" />}
                  <span>Editor: {editorTheme === 'light' ? 'Light' : 'Dark'}</span>
                </button>

                {/* Language Syntax Selector Pill Dropdown */}
                <div className="relative">
                  <button
                    onClick={() => setIsLangMenuOpen(!isLangMenuOpen)}
                    className={`flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-semibold transition-all border shadow-sm ${
                      editorTheme === 'light'
                        ? 'bg-slate-100 text-slate-900 border-slate-300 hover:bg-slate-200'
                        : 'glass-clear text-white border-white/20 hover:bg-white/10'
                    }`}
                    title="Switch Language Syntax Highlighting"
                  >
                    <FileCode size={13} />
                    <span>{LANGUAGES.find((l) => l.id === activeLanguage)?.label || 'Plain Text'}</span>
                    <ChevronDown size={13} className={`transition-transform duration-200 ${isLangMenuOpen ? 'rotate-180' : ''}`} />
                  </button>

                  {isLangMenuOpen && (
                    <div
                      className={`absolute left-0 mt-1.5 w-44 rounded-2xl p-1.5 z-50 border shadow-2xl backdrop-blur-2xl animate-in fade-in zoom-in-95 duration-100 ${
                        editorTheme === 'light'
                          ? 'bg-white/95 border-slate-300 text-slate-900 shadow-[0_15px_35px_rgba(0,0,0,0.15)]'
                          : 'glass-frosted border-white/20 text-white shadow-[0_20px_40px_rgba(0,0,0,0.7)]'
                      }`}
                    >
                      {LANGUAGES.map((lang) => (
                        <button
                          key={lang.id}
                          onClick={() => {
                            setActiveLanguage(lang.id);
                            setIsLangMenuOpen(false);
                            toast(`Syntax set to ${lang.label}`, "info");
                          }}
                          className={`w-full text-left px-3 py-1.5 rounded-xl text-xs font-medium transition-colors flex items-center justify-between ${
                            activeLanguage === lang.id
                              ? editorTheme === 'light'
                                ? 'bg-slate-200 font-bold text-slate-950'
                                : 'bg-white/20 font-bold text-white'
                              : editorTheme === 'light'
                              ? 'hover:bg-slate-100 text-slate-700'
                              : 'hover:bg-white/10 text-gray-300'
                          }`}
                        >
                          <span>{lang.label}</span>
                          {activeLanguage === lang.id && <span className="text-[10px] opacity-70">✓</span>}
                        </button>
                      ))}
                    </div>
                  )}
                </div>

                {/* Floating Find & Replace Toggle */}
                <button
                  onClick={() => editorHandleRef.current?.toggleFind()}
                  className={`flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-semibold transition-all border ${
                    editorTheme === 'light'
                      ? 'bg-slate-100 text-slate-700 border-slate-300 hover:bg-slate-200'
                      : 'glass-clear text-gray-300 hover:text-white border-white/10 hover:border-white/20'
                  }`}
                  title="Find & Replace (Ctrl+F)"
                >
                  <Search size={13} />
                  <span>Find</span>
                </button>

                {/* Mobile & Desktop Quick Selection & Clipboard Tools */}
                <button
                  onClick={() => editorHandleRef.current?.selectAll()}
                  className={`flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-semibold transition-all border ${
                    editorTheme === 'light'
                      ? 'bg-slate-100 text-slate-700 border-slate-300 hover:bg-slate-200'
                      : 'glass-clear text-gray-300 hover:text-white border-white/10 hover:border-white/20'
                  }`}
                  title="Select All Text (Tap to Select All)"
                >
                  <CheckSquare size={13} />
                  <span>Select All</span>
                </button>

                <button
                  onClick={() => editorHandleRef.current?.copy()}
                  className={`flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-semibold transition-all border ${
                    editorTheme === 'light'
                      ? 'bg-slate-100 text-slate-700 border-slate-300 hover:bg-slate-200'
                      : 'glass-clear text-gray-300 hover:text-white border-white/10 hover:border-white/20'
                  }`}
                  title="Copy (Ctrl+D to copy entire pad)"
                >
                  <Copy size={13} />
                  <span>Copy</span>
                </button>

                <button
                  onClick={() => editorHandleRef.current?.paste()}
                  className={`flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-semibold transition-all border ${
                    editorTheme === 'light'
                      ? 'bg-slate-100 text-slate-700 border-slate-300 hover:bg-slate-200'
                      : 'glass-clear text-gray-300 hover:text-white border-white/10 hover:border-white/20'
                  }`}
                  title="Paste from Clipboard"
                >
                  <Clipboard size={13} />
                  <span>Paste</span>
                </button>

                {/* 1-Click Text Utilities Dropdown */}
                <div className="relative">
                  <button
                    onClick={() => setIsToolsMenuOpen(!isToolsMenuOpen)}
                    className={`flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-semibold transition-all border ${
                      editorTheme === 'light'
                        ? 'bg-slate-100 text-slate-700 border-slate-300 hover:bg-slate-200'
                        : 'glass-clear text-gray-300 hover:text-white border-white/10 hover:border-white/20'
                    }`}
                    title="Text Utilities (Format JSON, Sort, Dedupe, Trim)"
                  >
                    <Wand2 size={13} />
                    <span>Tools</span>
                    <ChevronDown size={13} className={`transition-transform duration-200 ${isToolsMenuOpen ? 'rotate-180' : ''}`} />
                  </button>

                  {isToolsMenuOpen && (
                    <div
                      className={`absolute left-0 mt-1.5 w-48 rounded-2xl p-1.5 z-50 border shadow-2xl backdrop-blur-2xl animate-in fade-in zoom-in-95 duration-100 ${
                        editorTheme === 'light'
                          ? 'bg-white/95 border-slate-300 text-slate-900 shadow-[0_15px_35px_rgba(0,0,0,0.15)]'
                          : 'glass-frosted border-white/20 text-white shadow-[0_20px_40px_rgba(0,0,0,0.7)]'
                      }`}
                    >
                      {[
                        { id: "format-json", label: "Format JSON" },
                        { id: "sort-lines", label: "Sort Lines (A→Z)" },
                        { id: "dedupe-lines", label: "Remove Duplicates" },
                        { id: "trim-lines", label: "Trim Extra Spaces" },
                      ].map((tool) => (
                        <button
                          key={tool.id}
                          onClick={() => {
                            editorHandleRef.current?.transformText(tool.id as any);
                            setIsToolsMenuOpen(false);
                          }}
                          className={`w-full text-left px-3 py-1.5 rounded-xl text-xs font-medium transition-colors ${
                            editorTheme === 'light'
                              ? 'hover:bg-slate-100 text-slate-700'
                              : 'hover:bg-white/10 text-gray-300 hover:text-white'
                          }`}
                        >
                          {tool.label}
                        </button>
                      ))}
                    </div>
                  )}
                </div>

                {/* Run Code in Output Drawer */}
                <button
                  onClick={async () => {
                    if (!localText.trim()) {
                      toast("Write some code first", "info");
                      return;
                    }
                    if (activeLanguage === "json") {
                      try {
                        JSON.parse(localText);
                        setCodeOutput({ text: "Valid JSON!", error: false });
                      } catch (e: any) {
                        setCodeOutput({ text: e?.message || "Invalid JSON", error: true });
                      }
                      return;
                    }
                    const looksLikePython =
                      activeLanguage === "python" ||
                      (activeLanguage === "plaintext" && /\b(print\(|def |import )\b/.test(localText));
                    const runAsJs =
                      activeLanguage === "javascript" ||
                      (activeLanguage === "plaintext" && !looksLikePython);

                    if (runAsJs) {
                      setRunningCode(true);
                      const workerSrc = `
                        const logs = [];
                        const fmt = (a) => {
                          if (a === undefined) return 'undefined';
                          if (typeof a === 'object') { try { return JSON.stringify(a, null, 2); } catch { return String(a); } }
                          return String(a);
                        };
                        console.log = (...args) => logs.push(args.map(fmt).join(' '));
                        console.warn = (...args) => logs.push('[warn] ' + args.map(fmt).join(' '));
                        console.error = (...args) => logs.push('[error] ' + args.map(fmt).join(' '));
                        self.onmessage = (e) => {
                          try {
                            const code = String(e.data || '');
                            let res;
                            try {
                              res = (0, eval)(code);
                            } catch {
                              res = new Function(code)();
                            }
                            if (logs.length === 0 && res !== undefined) {
                              logs.push(fmt(res));
                            }
                            self.postMessage({ ok: true, out: logs.join('\\n') || '(No output)' });
                          } catch (err) {
                            self.postMessage({ ok: false, out: (err && err.stack) || String(err) });
                          }
                        };
                      `;
                      const blobUrl = URL.createObjectURL(new Blob([workerSrc], { type: "application/javascript" }));
                      const worker = new Worker(blobUrl);
                      const timer = setTimeout(() => {
                        worker.terminate();
                        URL.revokeObjectURL(blobUrl);
                        setCodeOutput({ text: "Execution timed out (3s limit)", error: true });
                        setRunningCode(false);
                      }, 3000);
                      worker.onmessage = (ev) => {
                        clearTimeout(timer);
                        worker.terminate();
                        URL.revokeObjectURL(blobUrl);
                        setCodeOutput({ text: ev.data.out, error: !ev.data.ok });
                        setRunningCode(false);
                      };
                      worker.postMessage(localText);
                      return;
                    }
                    setRunningCode(true);
                    try {
                      const res = await fetch("/api/execute", {
                        method: "POST",
                        headers: { "Content-Type": "application/json" },
                        body: JSON.stringify({
                          code: localText,
                          language: looksLikePython ? "python" : activeLanguage,
                        }),
                      });
                      const data = await res.json();
                      setCodeOutput({
                        text: data.output || data.stderr || data.error || "(No output)",
                        error: !!(data.stderr || data.error),
                      });
                    } catch (err: any) {
                      setCodeOutput({ text: "Execution error: " + (err?.message || "Failed"), error: true });
                    } finally {
                      setRunningCode(false);
                    }
                  }}
                  disabled={runningCode}
                  className={`flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-semibold transition-all border ${
                    editorTheme === 'light'
                      ? 'bg-slate-900 text-white border-slate-900 hover:bg-slate-800'
                      : 'bg-white/15 text-white border-white/25 hover:bg-white/25'
                  } disabled:opacity-50`}
                  title="Run code & view output below editor"
                >
                  <Play size={12} />
                  <span>{runningCode ? "Running..." : "Run"}</span>
                </button>
              </div>

              {/* Right Controls: Live Typing Presence (3 cycling dots) above Word & Character Stats Pill + Zen Mode Toggle */}
              <div className="flex items-center gap-2">
                <div className="flex flex-col items-end gap-1">
                  {(isTypingActive || connectionStatus === "Saving..." || activeUsers.length > 1) && (
                    <div
                      className={`flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-[10px] font-mono font-semibold border select-none transition-all ${
                        editorTheme === 'light'
                          ? 'bg-slate-100/80 text-slate-600 border-slate-300/80'
                          : 'glass-clear text-gray-300 border-white/15'
                      }`}
                      title={isTypingActive ? "Typing live..." : `${activeUsers.length} active`}
                    >
                      <span>
                        {isTypingActive || connectionStatus === "Saving..."
                          ? "Typing"
                          : `${activeUsers.length} live`}
                      </span>
                      <span className="inline-flex items-center gap-0.5" aria-hidden="true">
                        <span className="w-1 h-1 rounded-full bg-emerald-500 typing-dot-1" />
                        <span className="w-1 h-1 rounded-full bg-emerald-500 typing-dot-2" />
                        <span className="w-1 h-1 rounded-full bg-emerald-500 typing-dot-3" />
                      </span>
                    </div>
                  )}

                  <div
                    className={`flex items-center gap-2.5 px-3.5 py-1.5 rounded-full text-sm font-medium border shadow-sm backdrop-blur-md select-none transition-all ${
                      editorTheme === 'light'
                        ? 'bg-slate-100/90 text-slate-700 border-slate-300 shadow-[0_2px_8px_rgba(0,0,0,0.04)]'
                        : 'glass-clear text-gray-300 border-white/15 shadow-[0_4px_16px_rgba(0,0,0,0.3)]'
                    }`}
                    title="Live Document Statistics"
                  >
                    <span className="flex items-center gap-1.5">
                      <span className={`font-semibold ${editorTheme === 'light' ? 'text-slate-900' : 'text-white'}`}>
                        {wordCount.toLocaleString()}
                      </span>
                      <span className={`text-xs ${editorTheme === 'light' ? 'text-slate-500' : 'text-gray-400'}`}>
                        {wordCount === 1 ? 'word' : 'words'}
                      </span>
                    </span>
                    <span className={`w-1 h-1 rounded-full ${editorTheme === 'light' ? 'bg-slate-300' : 'bg-white/25'}`} />
                    <span className="flex items-center gap-1.5">
                      <span className={`font-semibold ${editorTheme === 'light' ? 'text-slate-900' : 'text-white'}`}>
                        {charCount.toLocaleString()}
                      </span>
                      <span className={`text-xs ${editorTheme === 'light' ? 'text-slate-500' : 'text-gray-400'}`}>
                        {charCount === 1 ? 'char' : 'chars'}
                      </span>
                    </span>
                  </div>
                </div>

                <button
                  onClick={() => setDistractionFree(!distractionFree)}
                  className={`p-2 rounded-full border transition-all ${
                    editorTheme === 'light'
                      ? 'bg-slate-100 text-slate-700 border-slate-300 hover:bg-slate-200'
                      : 'glass-clear text-gray-300 hover:text-white border-white/15 hover:bg-white/10'
                  }`}
                  title={distractionFree ? "Exit Zen / Focus Mode" : "Zen / Focus Mode (Hide Header)"}
                >
                  {distractionFree ? <Minimize2 size={15} /> : <Maximize2 size={15} />}
                </button>
              </div>
            </div>

            <div className="flex-1 flex flex-col min-h-[400px] relative overflow-hidden">
              <CollaborativeEditor 
                ref={editorHandleRef}
                slug={slug} 
                isBurned={isBurned || isReadOnly} 
                isDecoyMode={isDecoyMode}
                isLocked={settingsData?.locked || false}
                initialText={isBurned ? localText : undefined}
                language={activeLanguage}
                onStatsChange={(words, chars, text) => {
                  setWordCount(words);
                  setCharCount(chars);
                  setLocalText(text);
                }}
                onUsersChange={setActiveUsers}
                onTypingChange={setIsTypingActive}
                onStatusChange={setConnectionStatus}
              />
            </div>

            {/* Collapsible Code Runner Output Drawer */}
            {codeOutput && (
              <div className={`mt-3 rounded-2xl border p-3.5 font-mono text-xs relative ${
                editorTheme === 'light'
                  ? 'bg-slate-100 border-slate-300 text-slate-900'
                  : 'bg-black/60 border-white/15 text-gray-200'
              }`}>
                <div className="flex items-center justify-between mb-1.5 pb-1.5 border-b border-current/10">
                  <span className={`font-bold text-[11px] uppercase tracking-wider ${codeOutput.error ? "text-red-500" : "text-emerald-500"}`}>
                    {codeOutput.error ? "Execution Error" : "Code Output"}
                  </span>
                  <button
                    onClick={() => setCodeOutput(null)}
                    className="p-1 rounded-lg hover:bg-black/10 dark:hover:bg-white/10"
                    title="Close Output"
                  >
                    <X size={13} />
                  </button>
                </div>
                <pre className="whitespace-pre-wrap break-words max-h-40 overflow-y-auto leading-relaxed">{codeOutput.text}</pre>
              </div>
            )}
          </div>

          {/* Files Tab */}
          <div className={`w-full transition-all duration-300 ${
            activeTab === 'split'
              ? 'lg:col-start-2 lg:row-start-1 opacity-100 z-10'
              : `col-start-1 row-start-1 ${activeTab === 'files' ? 'opacity-100 z-10' : 'opacity-0 pointer-events-none z-0'}`
          }`}>
            <PadFiles
              slug={slug}
              isLocked={!!sessionStorage.getItem(`unlocked-${slug}`)}
              onGlobalFileDrop={() => {
                if (activeTab === "notes") setActiveTab("files");
              }}
            />
          </div>
        </div>
      </main>

      {/* Mobile Bottom Navigation */}
      {!distractionFree && (
        <div className="fixed bottom-0 left-0 right-0 z-40 flex sm:hidden glass-frosted/95 backdrop-blur-2xl border-t border-slate-300/70 dark:border-white/10 p-2 pb-4 justify-around shadow-[0_-8px_30px_rgb(0,0,0,0.2)] dark:shadow-[0_-8px_30px_rgb(0,0,0,0.5)]">
          <button
            onClick={() => setActiveTab("notes")}
            className={`flex-1 py-2 flex flex-col items-center justify-center gap-1 rounded-xl font-semibold text-xs transition-all ${activeTab === 'notes' ? 'text-foreground bg-slate-900/10 dark:bg-white/15' : 'text-slate-500 dark:text-gray-400 hover:text-foreground'}`}
          >
            <FileText size={20} />
            Notes
          </button>
          <button
            onClick={() => setActiveTab("files")}
            className={`flex-1 py-2 flex flex-col items-center justify-center gap-1 rounded-xl font-semibold text-xs transition-all ${activeTab === 'files' ? 'text-foreground bg-slate-900/10 dark:bg-white/15' : 'text-slate-500 dark:text-gray-400 hover:text-foreground'}`}
          >
            <UploadCloud size={20} />
            Files
          </button>
        </div>
      )}

      <ShareModal slug={slug} content={localText} isOpen={isShareModalOpen} onClose={() => setIsShareModalOpen(false)} />
      <SecurityModal slug={slug} isOpen={isSecurityModalOpen} onClose={() => setIsSecurityModalOpen(false)} />
      <ExportModal slug={slug} content={localText} metadata={settingsData} isOpen={isExportModalOpen} onClose={() => setIsExportModalOpen(false)} />
    </div>
    </ErrorBoundary>
  );
}
