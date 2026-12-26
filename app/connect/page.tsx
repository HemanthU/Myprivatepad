"use client";

import React, { useEffect, useMemo, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import {
  collection,
  addDoc,
  onSnapshot,
  orderBy,
  query,
  limit,
  doc,
  setDoc,
  getDoc,
  updateDoc,
  arrayUnion,
} from "firebase/firestore";
import { db } from "@/lib/firebase";
import ThemeToggle from "@/components/ThemeToggle";
import PadXLogo from "@/components/ui/PadXLogo";
import AntigravityParticles from "@/components/ui/AntigravityParticles";
import ConnectThemeModal from "@/components/connect/ConnectThemeModal";
import ChatInfoDrawer from "@/components/connect/ChatInfoDrawer";
import PollModal from "@/components/connect/PollModal";
import ForwardModal from "@/components/connect/ForwardModal";
import RemoteDesktopModal from "@/components/connect/RemoteDesktopModal";
import { RemoteControlEvent } from "@/lib/remoteControl";
import {
  BUBBLE_ACCENTS,
  ConnectBackgroundConfig,
  QUICK_EMOJIS,
  REACTION_EMOJIS,
  ThreadThemeConfig,
  WALLPAPER_PRESETS,
} from "@/lib/connectThemes";
import {
  PairedDevice,
  getOrCreateLocalDevice,
  getPairedDevices,
  removePairedDevice,
  upsertPairedDevice,
  isDeviceOnline,
} from "@/lib/dropDevices";
import { DROP_ICE_SERVERS, formatSize, compressImageFile, uint8ToBase64 } from "@/lib/fileUtils";
import { useToast } from "@/hooks/useToast";
import { format, formatDistanceToNow } from "date-fns";
import {
  Send,
  Paperclip,
  Laptop,
  Users,
  ChevronLeft,
  Radio,
  Plus,
  Copy,
  Download,
  MessageSquare,
  Monitor,
  Video,
  Mic,
  Square as StopIcon,
  X,
  Loader2,
  PanelLeftClose,
  PanelLeftOpen,
  Palette,
  Search,
  Info,
  Smile,
  Reply,
  Star,
  Trash2,
  Forward,
  Pin,
  Pencil,
  Check,
  CheckCheck,
  BarChart2,
  BellOff,
  Clock,
  Image as ImageIcon,
  FileText,
  MousePointer2,
  Pause,
  Play,
} from "lucide-react";

interface PollOption {
  text: string;
  votes: string[];
}

interface ChatMessage {
  id: string;
  senderId: string;
  senderName: string;
  type: "text" | "drop" | "image" | "audio" | "live" | "poll" | "remote";
  text?: string;
  mediaUrl?: string;
  thumbUrl?: string;
  fileType?: string;
  dropCode?: string;
  fileName?: string;
  fileSize?: number;
  createdAt: string;
  replyTo?: {
    id: string;
    senderName: string;
    text: string;
  };
  reactions?: Record<string, string>;
  starredBy?: string[];
  seenBy?: string[];
  edited?: boolean;
  deleted?: boolean;
  forwarded?: boolean;
  expiresAt?: string;
  pollQuestion?: string;
  pollOptions?: PollOption[];
}

interface ThreadMeta {
  pinnedMessage?: { id: string; senderName: string; text: string } | null;
  disappearingSeconds?: number;
  typing?: Record<string, { name: string; at: number }>;
}

type ActiveThread =
  | { kind: "device"; id: string; name: string }
  | { kind: "room"; id: string; name: string };

const DEFAULT_GLOBAL_BG: ConnectBackgroundConfig = {
  wallpaper: "particles",
  blurPx: 0,
  dimOpacity: 0.25,
};

const createTinyBlurPreview = (file: File): Promise<string | undefined> =>
  new Promise((resolve) => {
    const url = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => {
      try {
        const maxDim = 56;
        const scale = Math.min(maxDim / img.width, maxDim / img.height, 1);
        const w = Math.max(8, Math.round(img.width * scale));
        const h = Math.max(8, Math.round(img.height * scale));
        const canvas = document.createElement("canvas");
        canvas.width = w;
        canvas.height = h;
        const ctx = canvas.getContext("2d");
        if (!ctx) {
          URL.revokeObjectURL(url);
          resolve(undefined);
          return;
        }
        ctx.drawImage(img, 0, 0, w, h);
        const dataUrl = canvas.toDataURL("image/jpeg", 0.55);
        URL.revokeObjectURL(url);
        resolve(dataUrl);
      } catch {
        URL.revokeObjectURL(url);
        resolve(undefined);
      }
    };
    img.onerror = () => {
      URL.revokeObjectURL(url);
      resolve(undefined);
    };
    img.src = url;
  });

const isImageDropMessage = (m: ChatMessage) => {
  if (m.fileType?.startsWith("image/")) return true;
  if (m.thumbUrl) return true;
  const name = (m.fileName || "").toLowerCase();
  return /\.(png|jpe?g|gif|webp|bmp|svg|heic|avif)$/.test(name);
};

const playPopSound = () => {
  try {
    const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtx) return;
    const ctx = new AudioCtx();
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = "sine";
    osc.frequency.setValueAtTime(620, ctx.currentTime);
    osc.frequency.exponentialRampToValueAtTime(880, ctx.currentTime + 0.08);
    gain.gain.setValueAtTime(0.06, ctx.currentTime);
    gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + 0.12);
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start();
    osc.stop(ctx.currentTime + 0.12);
  } catch {}
};

export default function PadXConnectPage() {
  const router = useRouter();
  const { toast } = useToast();

  const [isDark, setIsDark] = useState(true);
  const [localDevice, setLocalDevice] = useState({ deviceId: "", deviceName: "PadX Device" });
  const [pairedDevices, setPairedDevices] = useState<PairedDevice[]>([]);
  const [rooms, setRooms] = useState<string[]>([]);
  const [onlineMap, setOnlineMap] = useState<Record<string, boolean>>({});
  const [activeThread, setActiveThread] = useState<ActiveThread | null>(null);
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [threadMeta, setThreadMeta] = useState<ThreadMeta>({});

  // UI & Layout state
  const [sidebarOpen, setSidebarOpen] = useState(true);
  const [sidebarSearch, setSidebarSearch] = useState("");
  const [showAddBar, setShowAddBar] = useState<"pair" | "room" | "remote" | null>(null);
  const [newRoomInput, setNewRoomInput] = useState("");
  const [pairInput, setPairInput] = useState("");
  const [infoDrawerOpen, setInfoDrawerOpen] = useState(false);
  const [chatSearchOpen, setChatSearchOpen] = useState(false);
  const [chatSearchQuery, setChatSearchQuery] = useState("");
  const [draggingOver, setDraggingOver] = useState(false);

  // Composer & Message Actions state
  const [textInput, setTextInput] = useState("");
  const [replyingTo, setReplyingTo] = useState<ChatMessage | null>(null);
  const [editingMsg, setEditingMsg] = useState<ChatMessage | null>(null);
  const [forwardingMsg, setForwardingMsg] = useState<ChatMessage | null>(null);
  const [reactingMsgId, setReactingMsgId] = useState<string | null>(null);
  const [highlightedMsgId, setHighlightedMsgId] = useState<string | null>(null);
  const [showEmojiPicker, setShowEmojiPicker] = useState(false);
  const [showAttachMenu, setShowAttachMenu] = useState(false);
  const [pollModalOpen, setPollModalOpen] = useState(false);

  // Media / WebRTC state
  const [recordingVoice, setRecordingVoice] = useState(false);
  const [livePreviewKind, setLivePreviewKind] = useState<"screen" | "camera" | "remote" | null>(null);
  const [activeRemoteCode, setActiveRemoteCode] = useState<string | null>(null);
  const [agentConnected, setAgentConnected] = useState(false);
  const [remoteControlPaused, setRemoteControlPaused] = useState(false);
  const [liveStreamPaused, setLiveStreamPaused] = useState(false);
  const [remoteViewer, setRemoteViewer] = useState<{ code: string; title?: string } | null>(null);
  const [remoteCodeInput, setRemoteCodeInput] = useState("");
  const [downloadedDrops, setDownloadedDrops] = useState<Record<string, string>>({});
  const [downloadingDrops, setDownloadingDrops] = useState<Record<string, number>>({});

  // Themes & Personalization
  const [globalBg, setGlobalBg] = useState<ConnectBackgroundConfig>(DEFAULT_GLOBAL_BG);
  const [threadThemes, setThreadThemes] = useState<Record<string, ThreadThemeConfig>>({});
  const [themeModalMode, setThemeModalMode] = useState<"global" | "thread" | null>(null);
  const [pinnedThreads, setPinnedThreads] = useState<string[]>([]);
  const [mutedThreads, setMutedThreads] = useState<string[]>([]);
  const [hiddenMsgIds, setHiddenMsgIds] = useState<string[]>([]);

  const fileInputRef = useRef<HTMLInputElement>(null);
  const imageInputRef = useRef<HTMLInputElement>(null);
  const messagesEndRef = useRef<HTMLDivElement>(null);
  const activePeersRef = useRef<RTCPeerConnection[]>([]);
  const mediaRecorderRef = useRef<MediaRecorder | null>(null);
  const liveStreamRef = useRef<MediaStream | null>(null);
  const liveVideoPreviewRef = useRef<HTMLVideoElement>(null);
  const agentWsRef = useRef<WebSocket | null>(null);
  const remoteReliableDcRef = useRef<RTCDataChannel | null>(null);
  const remoteControlPausedRef = useRef<boolean>(false);
  const lastClipPostedRef = useRef<string>("");
  const lastTypingSentRef = useRef<number>(0);
  const prevMsgCountRef = useRef<number>(0);

  // Watch html.dark class for live theme sync
  useEffect(() => {
    const syncDark = () => setIsDark(document.documentElement.classList.contains("dark"));
    syncDark();
    const obs = new MutationObserver(syncDark);
    obs.observe(document.documentElement, { attributes: true, attributeFilter: ["class"] });
    return () => obs.disconnect();
  }, []);

  // Load persisted settings & device info
  useEffect(() => {
    const dev = getOrCreateLocalDevice();
    setLocalDevice(dev);
    setPairedDevices(getPairedDevices());
    try {
      const savedRooms = JSON.parse(localStorage.getItem("padx_connect_rooms") || "[]");
      if (Array.isArray(savedRooms)) setRooms(savedRooms);

      const savedSidebar = localStorage.getItem("padx_connect_sidebar");
      if (savedSidebar !== null) setSidebarOpen(savedSidebar === "true");

      const savedGlobalBg = localStorage.getItem("padx_connect_global_bg");
      if (savedGlobalBg) setGlobalBg({ ...DEFAULT_GLOBAL_BG, ...JSON.parse(savedGlobalBg) });

      const savedThreadThemes = localStorage.getItem("padx_connect_thread_themes");
      if (savedThreadThemes) setThreadThemes(JSON.parse(savedThreadThemes));

      const savedPinned = localStorage.getItem("padx_connect_pinned");
      if (savedPinned) setPinnedThreads(JSON.parse(savedPinned));

      const savedMuted = localStorage.getItem("padx_connect_muted");
      if (savedMuted) setMutedThreads(JSON.parse(savedMuted));

      const savedHidden = localStorage.getItem("padx_connect_hidden_msgs");
      if (savedHidden) setHiddenMsgIds(JSON.parse(savedHidden));
    } catch {}

    return () => {
      activePeersRef.current.forEach((pc) => pc.close());
      liveStreamRef.current?.getTracks().forEach((t) => t.stop());
    };
  }, []);

  useEffect(() => {
    if (livePreviewKind && liveVideoPreviewRef.current && liveStreamRef.current) {
      liveVideoPreviewRef.current.srcObject = liveStreamRef.current;
      liveVideoPreviewRef.current.play().catch(() => {});
    }
  }, [livePreviewKind]);

  // Online status listeners for paired devices
  useEffect(() => {
    if (pairedDevices.length === 0) return;
    const unsubs = pairedDevices.map((d) =>
      onSnapshot(doc(db, "padSettings", `drop_device_${d.deviceId}`), (snap) => {
        setOnlineMap((prev) => ({ ...prev, [d.deviceId]: isDeviceOnline(snap.data()?.lastSeen) }));
      })
    );
    return () => unsubs.forEach((u) => u());
  }, [pairedDevices]);

  const getThreadDocKey = (thread: ActiveThread) =>
    thread.kind === "device"
      ? `connect_${[localDevice.deviceId, thread.id].sort().join("__")}`
      : `drop_room_${thread.id}`;

  const threadKeyId = (t: ActiveThread) => `${t.kind}:${t.id}`;

  // Listen to messages + metadata for active thread
  useEffect(() => {
    if (!activeThread || !localDevice.deviceId) {
      setMessages([]);
      setThreadMeta({});
      prevMsgCountRef.current = 0;
      return;
    }

    const docKey =
      activeThread.kind === "device"
        ? `connect_${[localDevice.deviceId, activeThread.id].sort().join("__")}`
        : `drop_room_${activeThread.id}`;

    const q = query(
      collection(db, "files", docKey, "messages"),
      orderBy("createdAt", "asc"),
      limit(150)
    );

    const unsubMsgs = onSnapshot(q, (snap) => {
      const now = Date.now();
      const list = snap.docs
        .map((d) => ({ id: d.id, ...(d.data() as Omit<ChatMessage, "id">) }))
        .filter((m) => !m.expiresAt || new Date(m.expiresAt).getTime() > now);

      // Sound alert on incoming new message
      if (prevMsgCountRef.current > 0 && list.length > prevMsgCountRef.current) {
        const newest = list[list.length - 1];
        if (
          newest &&
          newest.senderId !== localDevice.deviceId &&
          !mutedThreads.includes(threadKeyId(activeThread))
        ) {
          playPopSound();
        }
      }
      prevMsgCountRef.current = list.length;
      setMessages(list);

      // Mark unread incoming messages as seen
      list.forEach((m) => {
        if (
          m.senderId !== localDevice.deviceId &&
          !m.deleted &&
          !(m.seenBy || []).includes(localDevice.deviceId)
        ) {
          updateDoc(doc(db, "files", docKey, "messages", m.id), {
            seenBy: arrayUnion(localDevice.deviceId),
          }).catch(() => {});
        }
      });

      setTimeout(() => messagesEndRef.current?.scrollIntoView({ behavior: "smooth" }), 50);
    });

    const unsubMeta = onSnapshot(doc(db, "files", docKey), (snap) => {
      setThreadMeta((snap.data() as ThreadMeta) || {});
    });

    return () => {
      unsubMsgs();
      unsubMeta();
    };
  }, [activeThread, localDevice.deviceId, mutedThreads]);

  // Persistence helpers
  const toggleSidebar = () => {
    const next = !sidebarOpen;
    setSidebarOpen(next);
    localStorage.setItem("padx_connect_sidebar", String(next));
  };

  const updateGlobalBg = (next: ConnectBackgroundConfig) => {
    setGlobalBg(next);
    try {
      localStorage.setItem("padx_connect_global_bg", JSON.stringify(next));
    } catch {
      toast("Image too large to save in browser storage.", "error");
    }
  };

  const updateThreadTheme = (tKey: string, next: ThreadThemeConfig) => {
    const updated = { ...threadThemes, [tKey]: next };
    setThreadThemes(updated);
    try {
      localStorage.setItem("padx_connect_thread_themes", JSON.stringify(updated));
    } catch {
      toast("Image too large to save in browser storage.", "error");
    }
  };

  const resetThreadTheme = (tKey: string) => {
    const updated = { ...threadThemes };
    delete updated[tKey];
    setThreadThemes(updated);
    localStorage.setItem("padx_connect_thread_themes", JSON.stringify(updated));
  };

  const togglePinThread = (tKey: string) => {
    const next = pinnedThreads.includes(tKey)
      ? pinnedThreads.filter((k) => k !== tKey)
      : [tKey, ...pinnedThreads];
    setPinnedThreads(next);
    localStorage.setItem("padx_connect_pinned", JSON.stringify(next));
  };

  const toggleMuteThread = (tKey: string) => {
    const next = mutedThreads.includes(tKey)
      ? mutedThreads.filter((k) => k !== tKey)
      : [...mutedThreads, tKey];
    setMutedThreads(next);
    localStorage.setItem("padx_connect_muted", JSON.stringify(next));
  };

  const hideMessageLocally = (msgId: string) => {
    const next = Array.from(new Set([...hiddenMsgIds, msgId]));
    setHiddenMsgIds(next);
    localStorage.setItem("padx_connect_hidden_msgs", JSON.stringify(next));
  };

  const getExpiryIso = () => {
    const secs = threadMeta.disappearingSeconds || 0;
    if (!secs) return undefined;
    return new Date(Date.now() + secs * 1000).toISOString();
  };

  const notifyTyping = () => {
    if (!activeThread || !localDevice.deviceId) return;
    const now = Date.now();
    if (now - lastTypingSentRef.current < 2200) return;
    lastTypingSentRef.current = now;
    const docKey = getThreadDocKey(activeThread);
    setDoc(
      doc(db, "files", docKey),
      { typing: { [localDevice.deviceId]: { name: localDevice.deviceName, at: now } } },
      { merge: true }
    ).catch(() => {});
  };

  const handleSendText = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeThread || !textInput.trim()) return;
    const msg = textInput.trim();
    const docKey = getThreadDocKey(activeThread);
    setTextInput("");
    setShowEmojiPicker(false);

    if (editingMsg) {
      const targetId = editingMsg.id;
      setEditingMsg(null);
      await updateDoc(doc(db, "files", docKey, "messages", targetId), {
        text: msg,
        edited: true,
      });
      return;
    }

    const replyData = replyingTo
      ? {
          id: replyingTo.id,
          senderName: replyingTo.senderId === localDevice.deviceId ? "You" : replyingTo.senderName,
          text:
            replyingTo.text ||
            replyingTo.fileName ||
            (replyingTo.type === "image" ? "Photo" : replyingTo.type === "audio" ? "Voice message" : "Message"),
        }
      : undefined;
    setReplyingTo(null);

    const expiresAt = getExpiryIso();
    await addDoc(collection(db, "files", docKey, "messages"), {
      senderId: localDevice.deviceId,
      senderName: localDevice.deviceName,
      type: "text",
      text: msg,
      seenBy: [localDevice.deviceId],
      ...(replyData ? { replyTo: replyData } : {}),
      ...(expiresAt ? { expiresAt } : {}),
      createdAt: new Date().toISOString(),
    });
  };

  const handleSendPoll = async (question: string, options: string[]) => {
    if (!activeThread) return;
    const docKey = getThreadDocKey(activeThread);
    const expiresAt = getExpiryIso();
    await addDoc(collection(db, "files", docKey, "messages"), {
      senderId: localDevice.deviceId,
      senderName: localDevice.deviceName,
      type: "poll",
      pollQuestion: question,
      pollOptions: options.map((text) => ({ text, votes: [] })),
      seenBy: [localDevice.deviceId],
      ...(expiresAt ? { expiresAt } : {}),
      createdAt: new Date().toISOString(),
    });
  };

  const handleVotePoll = async (m: ChatMessage, optionIndex: number) => {
    if (!activeThread || !m.pollOptions) return;
    const docKey = getThreadDocKey(activeThread);
    const updated = m.pollOptions.map((opt, idx) => {
      const hasVoted = opt.votes.includes(localDevice.deviceId);
      if (idx === optionIndex) {
        return {
          ...opt,
          votes: hasVoted
            ? opt.votes.filter((v) => v !== localDevice.deviceId)
            : [...opt.votes, localDevice.deviceId],
        };
      }
      return opt;
    });
    await updateDoc(doc(db, "files", docKey, "messages", m.id), {
      pollOptions: updated,
    });
  };

  const handleSendFileInChat = async (file: File) => {
    if (!activeThread) return;
    const chars = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
    let dropId = "";
    for (let i = 0; i < 6; i++) dropId += chars[Math.floor(Math.random() * chars.length)];

    try {
      const pc = new RTCPeerConnection(DROP_ICE_SERVERS);
      activePeersRef.current.push(pc);
      const channel = pc.createDataChannel("file-beam");
      channel.binaryType = "arraybuffer";
      channel.bufferedAmountLowThreshold = 4 * 1024 * 1024;

      channel.onopen = async () => {
        const SLAB_SIZE = 4 * 1024 * 1024;
        const FRAME_SIZE = 128 * 1024;
        const HIGH_WATER = 8 * 1024 * 1024;
        let offset = 0;
        while (offset < file.size) {
          if (channel.readyState !== "open") break;
          const slabEnd = Math.min(offset + SLAB_SIZE, file.size);
          const slabBytes = new Uint8Array(await file.slice(offset, slabEnd).arrayBuffer());
          for (let pos = 0; pos < slabBytes.byteLength; pos += FRAME_SIZE) {
            if (channel.readyState !== "open") break;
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
          }
        }
        if (channel.readyState === "open") {
          channel.send(JSON.stringify({ __EOF__: true }));
          toast(`Sent "${file.name}"!`, "success");
        }
      };

      const dropDocId = `beam_${dropId}`;
      pc.onicecandidate = (e) => {
        if (e.candidate) {
          addDoc(collection(db, "files", dropDocId, "senderCandidates"), e.candidate.toJSON()).catch(() => {});
        }
      };
      const offer = await pc.createOffer();
      await pc.setLocalDescription(offer);
      await setDoc(doc(db, "files", dropDocId), {
        padId: "__beam__",
        fileName: file.name,
        fileSize: file.size,
        fileType: file.type || "application/octet-stream",
        offer: { type: offer.type, sdp: offer.sdp },
        createdAt: new Date().toISOString(),
      });

      let answerApplied = false;
      onSnapshot(doc(db, "files", dropDocId), (snap) => {
        const d = snap.data();
        if (d?.answer && !answerApplied) {
          answerApplied = true;
          pc.setRemoteDescription(new RTCSessionDescription(d.answer)).catch(() => {});
        }
      });
      onSnapshot(collection(db, "files", dropDocId, "receiverCandidates"), (snap) => {
        snap.docChanges().forEach((change) => {
          if (change.type === "added") {
            pc.addIceCandidate(new RTCIceCandidate(change.doc.data())).catch(() => {});
          }
        });
      });

      const isImage =
        file.type.startsWith("image/") ||
        /\.(png|jpe?g|gif|webp|bmp|svg|heic|avif)$/i.test(file.name);
      const thumbUrl = isImage ? await createTinyBlurPreview(file) : undefined;
      if (isImage) {
        const localUrl = URL.createObjectURL(file);
        setDownloadedDrops((prev) => ({ ...prev, [dropId]: localUrl }));
      }

      const docKey = getThreadDocKey(activeThread);
      const expiresAt = getExpiryIso();
      await addDoc(collection(db, "files", docKey, "messages"), {
        senderId: localDevice.deviceId,
        senderName: localDevice.deviceName,
        type: "drop",
        dropCode: dropId,
        fileName: file.name,
        fileSize: file.size,
        fileType: file.type || "application/octet-stream",
        seenBy: [localDevice.deviceId],
        ...(thumbUrl ? { thumbUrl } : {}),
        ...(expiresAt ? { expiresAt } : {}),
        createdAt: new Date().toISOString(),
      });
      toast(`Shared "${file.name}" in chat (Code: ${dropId})`, "info");
    } catch {
      toast("Failed to attach P2P file.", "error");
    }
  };

  const downloadDropImageInChat = async (m: ChatMessage) => {
    const code = m.dropCode;
    if (!code) return;
    if (downloadedDrops[code] || downloadingDrops[code] !== undefined) return;

    setDownloadingDrops((prev) => ({ ...prev, [code]: 0 }));
    const dropDocId = `beam_${code}`;
    let pc: RTCPeerConnection | null = null;
    let unsubSender: (() => void) | null = null;
    let timeoutId: ReturnType<typeof setTimeout> | null = null;

    const cleanup = () => {
      if (timeoutId) clearTimeout(timeoutId);
      if (unsubSender) unsubSender();
    };

    try {
      const snap = await getDoc(doc(db, "files", dropDocId));
      const data = snap.data();
      if (!data?.offer) {
        cleanup();
        setDownloadingDrops((prev) => {
          const next = { ...prev };
          delete next[code];
          return next;
        });
        router.push(`/drop/${code}`);
        return;
      }

      pc = new RTCPeerConnection(DROP_ICE_SERVERS);
      activePeersRef.current.push(pc);

      const totalSize = m.fileSize || data.fileSize || 0;
      const fileType = m.fileType || data.fileType || "image/png";
      const fileName = m.fileName || data.fileName || `image-${code}.png`;
      const chunks: ArrayBuffer[] = [];
      let received = 0;

      timeoutId = setTimeout(() => {
        cleanup();
        setDownloadingDrops((prev) => {
          const next = { ...prev };
          delete next[code];
          return next;
        });
        toast("Direct peer timed out. Opening Drop page...", "info");
        router.push(`/drop/${code}`);
      }, 15000);

      pc.ondatachannel = (event) => {
        const channel = event.channel;
        channel.binaryType = "arraybuffer";
        channel.onmessage = (ev) => {
          if (typeof ev.data === "string") {
            try {
              const ctrl = JSON.parse(ev.data);
              if (ctrl.__EOF__) {
                cleanup();
                const blob = new Blob(chunks, { type: fileType });
                const objectUrl = URL.createObjectURL(blob);
                setDownloadedDrops((prev) => ({ ...prev, [code]: objectUrl }));
                setDownloadingDrops((prev) => {
                  const next = { ...prev };
                  delete next[code];
                  return next;
                });
                const a = document.createElement("a");
                a.href = objectUrl;
                a.download = fileName;
                document.body.appendChild(a);
                a.click();
                a.remove();
                toast(`Downloaded "${fileName}"`, "success");
              }
            } catch {}
            return;
          }
          const buf = ev.data as ArrayBuffer;
          chunks.push(buf);
          received += buf.byteLength;
          if (totalSize > 0) {
            setDownloadingDrops((prev) => ({
              ...prev,
              [code]: Math.min(99, Math.round((received / totalSize) * 100)),
            }));
          }
        };
      };

      pc.onicecandidate = (e) => {
        if (e.candidate) {
          addDoc(collection(db, "files", dropDocId, "receiverCandidates"), e.candidate.toJSON()).catch(() => {});
        }
      };

      await pc.setRemoteDescription(new RTCSessionDescription(data.offer));
      const answer = await pc.createAnswer();
      await pc.setLocalDescription(answer);
      await updateDoc(doc(db, "files", dropDocId), {
        answer: { type: answer.type, sdp: answer.sdp },
      });

      unsubSender = onSnapshot(collection(db, "files", dropDocId, "senderCandidates"), (candSnap) => {
        candSnap.docChanges().forEach((change) => {
          if (change.type === "added") {
            pc?.addIceCandidate(new RTCIceCandidate(change.doc.data())).catch(() => {});
          }
        });
      });
    } catch {
      cleanup();
      setDownloadingDrops((prev) => {
        const next = { ...prev };
        delete next[code];
        return next;
      });
      router.push(`/drop/${code}`);
    }
  };

  const stopChatLiveMedia = () => {
    if (liveStreamRef.current) {
      liveStreamRef.current.getTracks().forEach((t) => t.stop());
      liveStreamRef.current = null;
    }
    if (agentWsRef.current) {
      agentWsRef.current.close();
      agentWsRef.current = null;
    }
    remoteReliableDcRef.current?.close();
    remoteReliableDcRef.current = null;
    setAgentConnected(false);
    setActiveRemoteCode(null);
    setRemoteControlPaused(false);
    setLiveStreamPaused(false);
    remoteControlPausedRef.current = false;
    setLivePreviewKind(null);
  };

  const toggleLiveStreamPause = () => {
    const next = !liveStreamPaused;
    setLiveStreamPaused(next);
    if (liveStreamRef.current) {
      liveStreamRef.current.getTracks().forEach((t) => {
        t.enabled = !next;
      });
    }
    if (remoteReliableDcRef.current?.readyState === "open") {
      remoteReliableDcRef.current.send(JSON.stringify({ type: "stream_paused", paused: next }));
    }
  };

  const postClipboardToChat = async (text: string, thread: ActiveThread) => {
    const cleaned = text.trim();
    if (!cleaned || cleaned === lastClipPostedRef.current) return;
    lastClipPostedRef.current = cleaned;
    const docKey = getThreadDocKey(thread);
    await addDoc(collection(db, "files", docKey, "messages"), {
      senderId: localDevice.deviceId,
      senderName: localDevice.deviceName,
      type: "text",
      text: cleaned,
      seenBy: [localDevice.deviceId],
      createdAt: new Date().toISOString(),
    });
    if (remoteReliableDcRef.current?.readyState === "open") {
      remoteReliableDcRef.current.send(JSON.stringify({ type: "clipboard_copied", text: cleaned }));
    }
  };

  // Sync browser copy events to active chat while hosting a remote session
  useEffect(() => {
    if (livePreviewKind !== "remote" || !activeThread) return;
    const onCopy = () => {
      const sel = window.getSelection()?.toString()?.trim();
      if (sel) {
        postClipboardToChat(sel, activeThread).catch(() => {});
      }
    };
    window.addEventListener("copy", onCopy);
    return () => window.removeEventListener("copy", onCopy);
  }, [livePreviewKind, activeThread, localDevice.deviceId]);

  const startChatLiveMedia = async (kind: "screen" | "camera" | "remote") => {
    if (!activeThread) return;
    const currentThread = activeThread;
    stopChatLiveMedia();
    try {
      let stream: MediaStream;
      if (kind === "screen" || kind === "remote") {
        try {
          stream = await navigator.mediaDevices.getDisplayMedia({ video: true, audio: true });
        } catch {
          stream = await navigator.mediaDevices.getDisplayMedia({ video: true, audio: false });
        }
      } else {
        try {
          stream = await navigator.mediaDevices.getUserMedia({ video: true, audio: true });
        } catch {
          stream = await navigator.mediaDevices.getUserMedia({ video: true, audio: false });
        }
      }

      stream.getVideoTracks().forEach((t) => {
        t.onended = () => stopChatLiveMedia();
      });
      liveStreamRef.current = stream;
      setLivePreviewKind(kind);

      const chars = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
      let dropId = "";
      for (let i = 0; i < 6; i++) dropId += chars[Math.floor(Math.random() * chars.length)];
      if (kind === "remote") setActiveRemoteCode(dropId);

      const pc = new RTCPeerConnection(DROP_ICE_SERVERS);
      activePeersRef.current.push(pc);
      stream.getTracks().forEach((track) => {
        pc.addTrack(track, stream);
      });

      if (kind === "remote") {
        // Connect optional local Windows Companion Agent on ws://127.0.0.1:8765
        try {
          const ws = new WebSocket("ws://127.0.0.1:8765");
          agentWsRef.current = ws;
          ws.onopen = () => setAgentConnected(true);
          ws.onclose = () => setAgentConnected(false);
          ws.onerror = () => setAgentConnected(false);
          ws.onmessage = (ev) => {
            try {
              const msg = JSON.parse(String(ev.data)) as RemoteControlEvent;
              if (msg.type === "clipboard_copied" && msg.text) {
                postClipboardToChat(msg.text, currentThread).catch(() => {});
              }
            } catch {}
          };
        } catch {
          setAgentConnected(false);
        }

        const forwardToAgent = (raw: string) => {
          if (remoteControlPausedRef.current) return;
          if (agentWsRef.current?.readyState === WebSocket.OPEN) {
            agentWsRef.current.send(raw);
          }
          try {
            const parsed = JSON.parse(raw) as RemoteControlEvent;
            if (parsed.type === "set_clipboard" && parsed.text) {
              navigator.clipboard?.writeText(parsed.text).catch(() => {});
              toast(`Remote pasted: "${parsed.text.slice(0, 40)}"`, "info");
            }
          } catch {}
        };

        const reliableDc = pc.createDataChannel("remote-control-reliable", { ordered: true });
        remoteReliableDcRef.current = reliableDc;
        reliableDc.onmessage = (ev) => forwardToAgent(String(ev.data));

        const cursorDc = pc.createDataChannel("remote-control-cursor", {
          ordered: false,
          maxRetransmits: 0,
        });
        cursorDc.onmessage = (ev) => forwardToAgent(String(ev.data));
      }

      const dropDocId = `beam_${dropId}`;
      const label =
        kind === "remote"
          ? "AnyDesk Remote Session"
          : kind === "screen"
          ? "Live Screen Share"
          : "Live Video Call";
      pc.onicecandidate = (e) => {
        if (e.candidate) {
          addDoc(collection(db, "files", dropDocId, "senderCandidates"), e.candidate.toJSON()).catch(() => {});
        }
      };

      const offer = await pc.createOffer();
      await pc.setLocalDescription(offer);
      await setDoc(doc(db, "files", dropDocId), {
        padId: "__beam__",
        fileName: label,
        fileSize: 0,
        fileType: kind === "remote" ? "remote-desktop/webrtc" : "live-stream/webrtc",
        isLiveStream: true,
        offer: { type: offer.type, sdp: offer.sdp },
        createdAt: new Date().toISOString(),
      });

      let answerApplied = false;
      onSnapshot(doc(db, "files", dropDocId), (snap) => {
        const d = snap.data();
        if (d?.answer && !answerApplied) {
          answerApplied = true;
          pc.setRemoteDescription(new RTCSessionDescription(d.answer)).catch(() => {});
        }
      });
      onSnapshot(collection(db, "files", dropDocId, "receiverCandidates"), (snap) => {
        snap.docChanges().forEach((change) => {
          if (change.type === "added") {
            pc.addIceCandidate(new RTCIceCandidate(change.doc.data())).catch(() => {});
          }
        });
      });

      await addDoc(collection(db, "files", getThreadDocKey(currentThread), "messages"), {
        senderId: localDevice.deviceId,
        senderName: localDevice.deviceName,
        type: kind === "remote" ? "remote" : "live",
        dropCode: dropId,
        fileName: label,
        seenBy: [localDevice.deviceId],
        createdAt: new Date().toISOString(),
      });
      toast(`${label} started! Code: ${dropId}`, "success");
    } catch {
      toast("Camera/screen permission denied.", "error");
    }
  };

  const sendInlineImage = async (rawFile: File) => {
    if (!activeThread) return;
    const file = await compressImageFile(rawFile, 1280, 0.78);
    if (file.size > 650 * 1024) {
      await handleSendFileInChat(file);
      return;
    }
    const b64 = uint8ToBase64(new Uint8Array(await file.arrayBuffer()));
    const dataUrl = `data:${file.type || "image/jpeg"};base64,${b64}`;
    const expiresAt = getExpiryIso();
    await addDoc(collection(db, "files", getThreadDocKey(activeThread), "messages"), {
      senderId: localDevice.deviceId,
      senderName: localDevice.deviceName,
      type: "image",
      mediaUrl: dataUrl,
      fileName: file.name,
      fileSize: file.size,
      seenBy: [localDevice.deviceId],
      ...(expiresAt ? { expiresAt } : {}),
      createdAt: new Date().toISOString(),
    });
  };

  const toggleVoiceNote = async () => {
    if (recordingVoice && mediaRecorderRef.current) {
      mediaRecorderRef.current.stop();
      setRecordingVoice(false);
      return;
    }
    if (!activeThread) return;
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      const recorder = new MediaRecorder(stream);
      const chunks: Blob[] = [];
      recorder.ondataavailable = (e) => {
        if (e.data.size > 0) chunks.push(e.data);
      };
      recorder.onstop = async () => {
        stream.getTracks().forEach((t) => t.stop());
        const blob = new Blob(chunks, { type: "audio/webm" });
        const fileName = `voice-${Date.now()}.webm`;
        if (blob.size <= 650 * 1024) {
          const b64 = uint8ToBase64(new Uint8Array(await blob.arrayBuffer()));
          const expiresAt = getExpiryIso();
          await addDoc(collection(db, "files", getThreadDocKey(activeThread), "messages"), {
            senderId: localDevice.deviceId,
            senderName: localDevice.deviceName,
            type: "audio",
            mediaUrl: `data:audio/webm;base64,${b64}`,
            fileName,
            fileSize: blob.size,
            seenBy: [localDevice.deviceId],
            ...(expiresAt ? { expiresAt } : {}),
            createdAt: new Date().toISOString(),
          });
        } else {
          await handleSendFileInChat(new File([blob], fileName, { type: "audio/webm" }));
        }
      };
      mediaRecorderRef.current = recorder;
      recorder.start();
      setRecordingVoice(true);
    } catch {
      toast("Microphone permission denied.", "error");
    }
  };

  const handleReact = async (m: ChatMessage, emoji: string) => {
    if (!activeThread) return;
    const docKey = getThreadDocKey(activeThread);
    const current = { ...(m.reactions || {}) };
    if (current[localDevice.deviceId] === emoji) {
      delete current[localDevice.deviceId];
    } else {
      current[localDevice.deviceId] = emoji;
    }
    setReactingMsgId(null);
    await updateDoc(doc(db, "files", docKey, "messages", m.id), { reactions: current });
  };

  const handleToggleStar = async (m: ChatMessage) => {
    if (!activeThread) return;
    const docKey = getThreadDocKey(activeThread);
    const list = m.starredBy || [];
    const next = list.includes(localDevice.deviceId)
      ? list.filter((id) => id !== localDevice.deviceId)
      : [...list, localDevice.deviceId];
    await updateDoc(doc(db, "files", docKey, "messages", m.id), { starredBy: next });
  };

  const handleDeleteForEveryone = async (m: ChatMessage) => {
    if (!activeThread || m.senderId !== localDevice.deviceId) return;
    const docKey = getThreadDocKey(activeThread);
    await updateDoc(doc(db, "files", docKey, "messages", m.id), {
      deleted: true,
      text: "",
      mediaUrl: "",
      thumbUrl: "",
    });
  };

  const handlePinMessage = async (m: ChatMessage | null) => {
    if (!activeThread) return;
    const docKey = getThreadDocKey(activeThread);
    await setDoc(
      doc(db, "files", docKey),
      {
        pinnedMessage: m
          ? {
              id: m.id,
              senderName: m.senderId === localDevice.deviceId ? "You" : m.senderName,
              text: m.text || m.fileName || m.pollQuestion || "Media",
            }
          : null,
      },
      { merge: true }
    );
  };

  const handleForwardToTarget = async (target: ActiveThread) => {
    if (!forwardingMsg) return;
    const docKey = getThreadDocKey(target);
    await addDoc(collection(db, "files", docKey, "messages"), {
      senderId: localDevice.deviceId,
      senderName: localDevice.deviceName,
      type: forwardingMsg.type,
      ...(forwardingMsg.text ? { text: forwardingMsg.text } : {}),
      ...(forwardingMsg.mediaUrl ? { mediaUrl: forwardingMsg.mediaUrl } : {}),
      ...(forwardingMsg.thumbUrl ? { thumbUrl: forwardingMsg.thumbUrl } : {}),
      ...(forwardingMsg.fileType ? { fileType: forwardingMsg.fileType } : {}),
      ...(forwardingMsg.dropCode ? { dropCode: forwardingMsg.dropCode } : {}),
      ...(forwardingMsg.fileName ? { fileName: forwardingMsg.fileName } : {}),
      ...(forwardingMsg.fileSize ? { fileSize: forwardingMsg.fileSize } : {}),
      forwarded: true,
      seenBy: [localDevice.deviceId],
      createdAt: new Date().toISOString(),
    });
    toast(`Forwarded to ${target.name}`, "success");
    setForwardingMsg(null);
  };

  const jumpToMessage = (msgId: string) => {
    const el = document.getElementById(`msg-${msgId}`);
    if (el) {
      el.scrollIntoView({ behavior: "smooth", block: "center" });
      setHighlightedMsgId(msgId);
      setTimeout(() => setHighlightedMsgId(null), 1600);
    }
  };

  const handleQuickPair = async (e: React.FormEvent) => {
    e.preventDefault();
    const cleaned = pairInput.trim().toUpperCase();
    if (!cleaned) return;
    const snap = await getDoc(doc(db, "padSettings", `drop_pair_${cleaned}`));
    if (!snap.exists()) {
      toast("Pair code not found.", "error");
      return;
    }
    const data = snap.data();
    await setDoc(
      doc(db, "padSettings", `drop_pair_${cleaned}`),
      { responderId: localDevice.deviceId, responderName: localDevice.deviceName },
      { merge: true }
    );
    const updated = upsertPairedDevice({
      deviceId: data.initiatorId,
      deviceName: data.initiatorName || "Device",
      pairedAt: new Date().toISOString(),
    });
    setPairedDevices(updated);
    setPairInput("");
    setShowAddBar(null);
    setActiveThread({ kind: "device", id: data.initiatorId, name: data.initiatorName || "Device" });
  };

  const handleAddRoom = (e: React.FormEvent) => {
    e.preventDefault();
    const cleaned = newRoomInput.trim().toUpperCase().replace(/[^A-Z0-9]/g, "").slice(0, 10);
    if (!cleaned) return;
    const next = Array.from(new Set([cleaned, ...rooms]));
    setRooms(next);
    localStorage.setItem("padx_connect_rooms", JSON.stringify(next));
    setNewRoomInput("");
    setShowAddBar(null);
    setActiveThread({ kind: "room", id: cleaned, name: `Room ${cleaned}` });
  };

  // Effective Theme & Background resolution
  const activeKey = activeThread ? threadKeyId(activeThread) : "";
  const activeThreadTheme: ThreadThemeConfig = (activeKey && threadThemes[activeKey]) || {
    wallpaper: "inherit",
    accent: "emerald",
  };
  const accentTheme = BUBBLE_ACCENTS[activeThreadTheme.accent || "emerald"];

  const effectiveWallpaper =
    activeThread && activeThreadTheme.wallpaper !== "inherit"
      ? activeThreadTheme.wallpaper
      : globalBg.wallpaper;
  const effectiveCustomImg =
    activeThread && activeThreadTheme.wallpaper === "custom"
      ? activeThreadTheme.customImageUrl
      : globalBg.customImageUrl;
  const effectiveBlur =
    activeThread && activeThreadTheme.wallpaper !== "inherit"
      ? activeThreadTheme.blurPx ?? 0
      : globalBg.blurPx;
  const effectiveDim =
    activeThread && activeThreadTheme.wallpaper !== "inherit"
      ? activeThreadTheme.dimOpacity ?? 0.25
      : globalBg.dimOpacity;
  const effectivePosX =
    activeThread && activeThreadTheme.wallpaper !== "inherit"
      ? activeThreadTheme.posX ?? 50
      : globalBg.posX ?? 50;
  const effectivePosY =
    activeThread && activeThreadTheme.wallpaper !== "inherit"
      ? activeThreadTheme.posY ?? 50
      : globalBg.posY ?? 50;
  const effectiveScale =
    activeThread && activeThreadTheme.wallpaper !== "inherit"
      ? activeThreadTheme.scale ?? 100
      : globalBg.scale ?? 100;

  const renderBackgroundLayer = () => {
    if (effectiveWallpaper === "particles") {
      return <AntigravityParticles isDark={isDark} />;
    }
    if (effectiveWallpaper === "custom" && effectiveCustomImg) {
      return (
        <div className="fixed inset-0 pointer-events-none z-0 overflow-hidden">
          <div
            className="absolute -inset-[10%] bg-cover bg-no-repeat transition-transform duration-75"
            style={{
              backgroundImage: `url(${effectiveCustomImg})`,
              backgroundPosition: `${effectivePosX}% ${effectivePosY}%`,
              transform: `translate(${(50 - effectivePosX) * 0.18}%, ${(50 - effectivePosY) * 0.18}%) scale(${effectiveScale / 100})`,
              filter: effectiveBlur ? `blur(${effectiveBlur}px)` : undefined,
            }}
          />
          <div
            className="absolute inset-0"
            style={{
              backgroundColor: isDark
                ? `rgba(0, 0, 0, ${effectiveDim})`
                : `rgba(255, 255, 255, ${effectiveDim * 0.7})`,
            }}
          />
        </div>
      );
    }
    const preset = WALLPAPER_PRESETS[effectiveWallpaper] || WALLPAPER_PRESETS.minimal;
    return (
      <div className="fixed inset-0 pointer-events-none z-0 overflow-hidden">
        <div
          className="absolute inset-0"
          style={{
            background: isDark ? preset.darkStyle : preset.lightStyle,
            filter: effectiveBlur ? `blur(${effectiveBlur}px)` : undefined,
          }}
        />
        <div
          className="absolute inset-0"
          style={{
            backgroundColor: isDark
              ? `rgba(0, 0, 0, ${effectiveDim * 0.6})`
              : `rgba(255, 255, 255, ${effectiveDim * 0.35})`,
          }}
        />
      </div>
    );
  };

  // Filtered & sorted sidebar threads
  const sortedDevices = useMemo(() => {
    const q = sidebarSearch.trim().toLowerCase();
    return [...pairedDevices]
      .filter((d) => !q || d.deviceName.toLowerCase().includes(q))
      .sort((a, b) => {
        const aPin = pinnedThreads.includes(`device:${a.deviceId}`) ? 1 : 0;
        const bPin = pinnedThreads.includes(`device:${b.deviceId}`) ? 1 : 0;
        return bPin - aPin;
      });
  }, [pairedDevices, sidebarSearch, pinnedThreads]);

  const sortedRooms = useMemo(() => {
    const q = sidebarSearch.trim().toLowerCase();
    return [...rooms]
      .filter((r) => !q || r.toLowerCase().includes(q))
      .sort((a, b) => {
        const aPin = pinnedThreads.includes(`room:${a}`) ? 1 : 0;
        const bPin = pinnedThreads.includes(`room:${b}`) ? 1 : 0;
        return bPin - aPin;
      });
  }, [rooms, sidebarSearch, pinnedThreads]);

  // Typing status for current thread
  const typingNames = useMemo(() => {
    const now = Date.now();
    const map = threadMeta.typing || {};
    return Object.entries(map)
      .filter(([id, val]) => id !== localDevice.deviceId && now - val.at < 4500)
      .map(([, val]) => val.name);
  }, [threadMeta.typing, localDevice.deviceId]);

  const visibleMessages = useMemo(() => {
    const q = chatSearchQuery.trim().toLowerCase();
    return messages.filter((m) => {
      if (hiddenMsgIds.includes(m.id)) return false;
      if (!q) return true;
      return (
        (m.text || "").toLowerCase().includes(q) ||
        (m.fileName || "").toLowerCase().includes(q) ||
        (m.pollQuestion || "").toLowerCase().includes(q)
      );
    });
  }, [messages, hiddenMsgIds, chatSearchQuery]);

  const renderFormattedText = (text: string) => {
    const codeMatch = text.match(/^```([\s\S]*)```$/);
    if (codeMatch) {
      return (
        <pre className="p-2.5 rounded-xl bg-black/40 text-emerald-300 font-mono text-[11px] overflow-x-auto border border-white/10">
          <code>{codeMatch[1].trim()}</code>
        </pre>
      );
    }
    const parts = text.split(/(https?:\/\/[^\s]+)/gi);
    return parts.map((part, idx) =>
      /^https?:\/\//i.test(part) ? (
        <a
          key={idx}
          href={part}
          target="_blank"
          rel="noreferrer"
          className="underline decoration-emerald-400/70 underline-offset-2 hover:opacity-80 break-all"
        >
          {part}
        </a>
      ) : (
        <React.Fragment key={idx}>{part}</React.Fragment>
      )
    );
  };

  return (
    <div className="h-screen bg-background text-foreground flex flex-col font-sans overflow-hidden relative">
      {renderBackgroundLayer()}

      {/* Top Bar */}
      <header className="w-full px-4 sm:px-5 py-2.5 border-b border-slate-900/10 dark:border-white/12 bg-white/82 dark:bg-zinc-950/80 backdrop-blur-2xl backdrop-saturate-150 flex items-center justify-between shrink-0 z-20 relative shadow-sm">
        <div className="flex items-center gap-2.5">
          <button
            onClick={toggleSidebar}
            className="hidden md:inline-flex p-2 rounded-xl bg-slate-900/5 hover:bg-slate-900/10 dark:bg-white/8 dark:hover:bg-white/15 border border-slate-900/10 dark:border-white/12 transition"
            title={sidebarOpen ? "Collapse Sidebar" : "Expand Sidebar"}
          >
            {sidebarOpen ? <PanelLeftClose size={16} /> : <PanelLeftOpen size={16} />}
          </button>
          <button
            onClick={() => router.push("/drop")}
            className="p-1.5 rounded-full bg-slate-900/5 hover:bg-slate-900/10 dark:bg-white/8 dark:hover:bg-white/15 border border-slate-900/10 dark:border-white/12 transition"
            title="Back to PadX Drop"
          >
            <ChevronLeft size={16} />
          </button>
          <div className="flex items-baseline gap-2">
            <PadXLogo size="sm" />
            <span className="text-[11px] font-black uppercase tracking-[0.25em] text-slate-500 dark:text-zinc-400">
              CONNECT
            </span>
          </div>
        </div>
        <div className="flex items-center gap-2">
          <button
            onClick={() => setThemeModalMode("global")}
            className="p-2 rounded-xl bg-slate-900/5 hover:bg-slate-900/10 dark:bg-white/8 dark:hover:bg-white/15 border border-slate-900/10 dark:border-white/12 flex items-center gap-1.5 text-xs font-bold transition"
            title="Customize Background & Wallpaper"
          >
            <Palette size={15} />
            <span className="hidden sm:inline">Wallpaper</span>
          </button>
          <span className="hidden sm:inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full bg-slate-900/5 dark:bg-white/8 border border-slate-900/10 dark:border-white/12 text-xs font-bold">
            <span className="w-2 h-2 rounded-full bg-emerald-500" />
            {localDevice.deviceName}
          </span>
          <ThemeToggle />
        </div>
      </header>

      {/* Main Split Chat Layout */}
      <div className="flex-1 flex overflow-hidden relative z-10">
        {/* Collapsible Sidebar */}
        <aside
          className={`border-r border-slate-900/10 dark:border-white/12 bg-white/82 dark:bg-zinc-950/78 backdrop-blur-2xl backdrop-saturate-150 flex flex-col shrink-0 transition-all duration-300 shadow-lg ${
            activeThread ? "hidden md:flex" : "flex w-full"
          } ${sidebarOpen ? "md:w-80" : "md:w-0 md:overflow-hidden md:border-r-0"}`}
        >
          {/* Sidebar Search + Add Buttons */}
          <div className="p-3 border-b border-slate-900/10 dark:border-white/10 space-y-2.5">
            <div className="flex items-center gap-2 px-3 py-2 rounded-2xl bg-slate-900/5 dark:bg-white/8 border border-slate-900/10 dark:border-white/12">
              <Search size={13} className="text-slate-400 shrink-0" />
              <input
                value={sidebarSearch}
                onChange={(e) => setSidebarSearch(e.target.value)}
                placeholder="Search devices or rooms..."
                className="flex-1 bg-transparent text-xs outline-none"
              />
              {sidebarSearch && (
                <button onClick={() => setSidebarSearch("")} className="text-slate-400 hover:text-foreground">
                  <X size={12} />
                </button>
              )}
            </div>
            <div className="flex items-center gap-2">
              <button
                onClick={() => setShowAddBar(showAddBar === "pair" ? null : "pair")}
                className="flex-1 py-2 px-2.5 rounded-xl bg-slate-900/5 hover:bg-slate-900/10 dark:bg-white/8 dark:hover:bg-white/14 border border-slate-900/10 dark:border-white/12 text-[11px] font-bold flex items-center justify-center gap-1 transition"
              >
                <Plus size={12} /> Pair
              </button>
              <button
                onClick={() => setShowAddBar(showAddBar === "room" ? null : "room")}
                className="flex-1 py-2 px-2.5 rounded-xl bg-slate-900/5 hover:bg-slate-900/10 dark:bg-white/8 dark:hover:bg-white/14 border border-slate-900/10 dark:border-white/12 text-[11px] font-bold flex items-center justify-center gap-1 transition"
              >
                <Users size={12} /> Room
              </button>
              <button
                onClick={() => setShowAddBar(showAddBar === "remote" ? null : "remote")}
                className="flex-1 py-2 px-2.5 rounded-xl bg-emerald-500/12 hover:bg-emerald-500/20 text-emerald-500 border border-emerald-500/25 text-[11px] font-bold flex items-center justify-center gap-1 transition"
                title="Control a device by 6-char Remote Code"
              >
                <MousePointer2 size={12} /> Remote
              </button>
            </div>
          </div>

          {showAddBar === "remote" && (
            <form
              onSubmit={(e) => {
                e.preventDefault();
                const c = remoteCodeInput.trim().toUpperCase();
                if (!c) return;
                setRemoteViewer({ code: c, title: `Remote Session ${c}` });
                setRemoteCodeInput("");
                setShowAddBar(null);
              }}
              className="p-3 border-b border-slate-900/10 dark:border-white/10 flex gap-2"
            >
              <input
                value={remoteCodeInput}
                onChange={(e) => setRemoteCodeInput(e.target.value.toUpperCase())}
                placeholder="Remote Code (e.g. X7K9P2)"
                className="flex-1 px-3 py-1.5 rounded-xl bg-slate-900/5 dark:bg-white/8 border border-slate-900/15 dark:border-white/15 text-xs font-mono uppercase outline-none"
              />
              <button type="submit" className="px-3 py-1.5 rounded-xl bg-emerald-500 text-white text-xs font-bold">
                Control
              </button>
            </form>
          )}

          {showAddBar === "pair" && (
            <form onSubmit={handleQuickPair} className="p-3 border-b border-slate-900/10 dark:border-white/10 flex gap-2">
              <input
                value={pairInput}
                onChange={(e) => setPairInput(e.target.value.toUpperCase())}
                placeholder="Pair Code"
                className="flex-1 px-3 py-1.5 rounded-xl bg-slate-900/5 dark:bg-white/8 border border-slate-900/15 dark:border-white/15 text-xs font-mono uppercase outline-none"
              />
              <button type="submit" className="px-3 py-1.5 rounded-xl bg-emerald-500 text-white text-xs font-bold">
                Link
              </button>
            </form>
          )}

          {showAddBar === "room" && (
            <form onSubmit={handleAddRoom} className="p-3 border-b border-slate-900/10 dark:border-white/10 flex gap-2">
              <input
                value={newRoomInput}
                onChange={(e) => setNewRoomInput(e.target.value.toUpperCase())}
                placeholder="Room (e.g. TEAM1)"
                className="flex-1 px-3 py-1.5 rounded-xl bg-slate-900/5 dark:bg-white/8 border border-slate-900/15 dark:border-white/15 text-xs font-mono uppercase outline-none"
              />
              <button type="submit" className="px-3 py-1.5 rounded-xl bg-emerald-500 text-white text-xs font-bold">
                Join
              </button>
            </form>
          )}

          <div className="flex-1 overflow-y-auto p-2.5 space-y-1">
            <p className="px-2 pt-1 text-[10px] font-mono uppercase tracking-wider text-slate-500 dark:text-zinc-400">
              Paired Devices
            </p>
            {sortedDevices.length === 0 ? (
              <p className="px-2 py-2 text-xs text-slate-500 dark:text-zinc-400">No paired devices</p>
            ) : (
              sortedDevices.map((d) => {
                const key = `device:${d.deviceId}`;
                const isPinned = pinnedThreads.includes(key);
                const isMuted = mutedThreads.includes(key);
                const isActive = activeThread?.kind === "device" && activeThread.id === d.deviceId;
                return (
                  <button
                    key={d.deviceId}
                    onClick={() => setActiveThread({ kind: "device", id: d.deviceId, name: d.deviceName })}
                    className={`w-full flex items-center justify-between px-3 py-2.5 rounded-2xl text-left transition-all ${
                      isActive
                        ? "bg-slate-900 text-white dark:bg-white dark:text-zinc-950 shadow-md"
                        : "hover:bg-slate-900/6 dark:hover:bg-white/8"
                    }`}
                  >
                    <div className="flex items-center gap-2.5 min-w-0">
                      <div
                        className={`w-8 h-8 rounded-full flex items-center justify-center shrink-0 relative ${
                          isActive
                            ? "bg-white/15 dark:bg-zinc-900/15"
                            : "bg-slate-900/8 dark:bg-white/10"
                        }`}
                      >
                        <Laptop size={14} />
                        <span
                          className={`absolute -bottom-0.5 -right-0.5 w-2.5 h-2.5 rounded-full border-2 border-white dark:border-zinc-950 ${
                            onlineMap[d.deviceId] ? "bg-emerald-500" : "bg-slate-400/60"
                          }`}
                        />
                      </div>
                      <div className="min-w-0">
                        <p className="text-sm font-bold truncate">{d.deviceName}</p>
                        <p className={`text-xs truncate ${isActive ? "opacity-75" : "text-slate-500 dark:text-zinc-400"}`}>
                          {onlineMap[d.deviceId] ? "Online" : "Offline"}
                        </p>
                      </div>
                    </div>
                    <div className="flex items-center gap-1.5 shrink-0">
                      {isPinned && <Pin size={11} className="opacity-65" />}
                      {isMuted && <BellOff size={11} className="opacity-65" />}
                    </div>
                  </button>
                );
              })
            )}

            <p className="px-2 pt-3 text-[10px] font-mono uppercase tracking-wider text-slate-500 dark:text-zinc-400">
              Rooms
            </p>
            {sortedRooms.length === 0 ? (
              <p className="px-2 py-2 text-xs text-slate-500 dark:text-zinc-400">No rooms joined</p>
            ) : (
              sortedRooms.map((r) => {
                const key = `room:${r}`;
                const isPinned = pinnedThreads.includes(key);
                const isMuted = mutedThreads.includes(key);
                const isActive = activeThread?.kind === "room" && activeThread.id === r;
                return (
                  <button
                    key={r}
                    onClick={() => setActiveThread({ kind: "room", id: r, name: `Room ${r}` })}
                    className={`w-full flex items-center justify-between gap-2.5 px-3 py-2.5 rounded-2xl text-left transition-all ${
                      isActive
                        ? "bg-slate-900 text-white dark:bg-white dark:text-zinc-950 shadow-md"
                        : "hover:bg-slate-900/6 dark:hover:bg-white/8"
                    }`}
                  >
                    <div className="flex items-center gap-2.5 min-w-0">
                      <div
                        className={`w-8 h-8 rounded-full flex items-center justify-center shrink-0 ${
                          isActive
                            ? "bg-white/15 dark:bg-zinc-900/15"
                            : "bg-emerald-500/15 text-emerald-500"
                        }`}
                      >
                        <Users size={14} />
                      </div>
                      <div className="min-w-0">
                        <p className="text-sm font-mono font-bold truncate">#{r}</p>
                        <p className={`text-xs truncate ${isActive ? "opacity-75" : "text-slate-500 dark:text-zinc-400"}`}>
                          Group Room
                        </p>
                      </div>
                    </div>
                    <div className="flex items-center gap-1.5 shrink-0">
                      {isPinned && <Pin size={11} className="opacity-65" />}
                      {isMuted && <BellOff size={11} className="opacity-65" />}
                    </div>
                  </button>
                );
              })
            )}
          </div>
        </aside>

        {/* Center Chat & File Transfer Stream */}
        <main
          className={`flex-1 flex flex-col min-w-0 relative ${activeThread ? "flex" : "hidden md:flex"}`}
          onDragOver={(e) => {
            if (!activeThread) return;
            e.preventDefault();
            setDraggingOver(true);
          }}
          onDragLeave={() => setDraggingOver(false)}
          onDrop={(e) => {
            e.preventDefault();
            setDraggingOver(false);
            if (!activeThread) return;
            const dropped = Array.from(e.dataTransfer.files || []);
            dropped.forEach((f) => handleSendFileInChat(f));
          }}
        >
          {draggingOver && (
            <div className="absolute inset-0 z-30 bg-emerald-500/15 backdrop-blur-sm border-2 border-dashed border-emerald-400 m-3 rounded-3xl flex flex-col items-center justify-center gap-2 pointer-events-none">
              <Radio size={28} className="text-emerald-400 animate-pulse" />
              <p className="text-sm font-extrabold">Drop files to send via P2P</p>
            </div>
          )}

          {!activeThread ? (
            <div className="flex-1 flex flex-col items-center justify-center p-6 text-center">
              <div className="max-w-sm rounded-3xl p-8 bg-white/84 dark:bg-zinc-950/80 backdrop-blur-2xl backdrop-saturate-150 border border-slate-900/10 dark:border-white/12 shadow-2xl flex flex-col items-center gap-3">
                <div className="w-14 h-14 rounded-2xl bg-emerald-500/15 border border-emerald-500/30 text-emerald-500 flex items-center justify-center">
                  <MessageSquare size={26} />
                </div>
                <p className="text-sm font-extrabold text-foreground">Select a Device or Room</p>
                <p className="text-xs text-slate-600 dark:text-zinc-400 leading-relaxed">
                  Encrypted WhatsApp-style chat with P2P files, blurred image previews, voice notes, polls, reactions, and custom wallpapers.
                </p>
              </div>
            </div>
          ) : (
            <>
              {/* Thread Header */}
              <div className="px-4 py-2.5 border-b border-slate-900/10 dark:border-white/12 bg-white/82 dark:bg-zinc-950/80 backdrop-blur-2xl backdrop-saturate-150 flex items-center justify-between gap-2 shrink-0 shadow-sm">
                <div className="flex items-center gap-2.5 min-w-0">
                  <button
                    onClick={() => setActiveThread(null)}
                    className="md:hidden p-1.5 rounded-full bg-slate-900/5 dark:bg-white/10 border border-slate-900/10 dark:border-white/15"
                  >
                    <ChevronLeft size={16} />
                  </button>
                  <button
                    onClick={() => setInfoDrawerOpen((v) => !v)}
                    className="flex items-center gap-2.5 text-left min-w-0 group"
                  >
                    <div className="w-9 h-9 rounded-full bg-emerald-500/15 border border-emerald-500/25 text-emerald-500 flex items-center justify-center shrink-0 relative">
                      {activeThread.kind === "device" ? <Laptop size={16} /> : <Users size={16} />}
                      {activeThread.kind === "device" && (
                        <span
                          className={`absolute -bottom-0.5 -right-0.5 w-2.5 h-2.5 rounded-full border-2 border-white dark:border-zinc-950 ${
                            onlineMap[activeThread.id] ? "bg-emerald-500" : "bg-slate-400"
                          }`}
                        />
                      )}
                    </div>
                    <div className="min-w-0">
                      <h2 className="text-base font-extrabold truncate group-hover:underline flex items-center gap-1.5">
                        {activeThread.name}
                        {threadMeta.disappearingSeconds ? (
                          <Clock size={13} className="text-emerald-500 shrink-0" />
                        ) : null}
                      </h2>
                      <p className="text-xs text-slate-500 dark:text-zinc-400 truncate">
                        {typingNames.length > 0 ? (
                          <span className="text-emerald-500 font-bold animate-pulse">
                            {typingNames.join(", ")} typing...
                          </span>
                        ) : activeThread.kind === "device" ? (
                          onlineMap[activeThread.id] ? "Online" : "Offline"
                        ) : (
                          `Room #${activeThread.id}`
                        )}
                      </p>
                    </div>
                  </button>
                </div>
                <div className="flex items-center gap-1.5 shrink-0">
                  <button
                    onClick={() => {
                      setChatSearchOpen((v) => !v);
                      setChatSearchQuery("");
                    }}
                    className={`p-2 rounded-xl border transition ${
                      chatSearchOpen
                        ? "bg-emerald-500/15 border-emerald-500/40 text-emerald-500"
                        : "bg-slate-900/5 hover:bg-slate-900/10 dark:bg-white/8 dark:hover:bg-white/14 border-slate-900/10 dark:border-white/12"
                    }`}
                    title="Search in Chat"
                  >
                    <Search size={14} />
                  </button>
                  <button
                    onClick={() => setThemeModalMode("thread")}
                    className="p-2 rounded-xl bg-slate-900/5 hover:bg-slate-900/10 dark:bg-white/8 dark:hover:bg-white/14 border border-slate-900/10 dark:border-white/12 transition"
                    title="Chat Theme & Wallpaper"
                  >
                    <Palette size={14} />
                  </button>
                  <button
                    onClick={() => startChatLiveMedia("remote")}
                    className="p-2 rounded-xl bg-emerald-500/15 hover:bg-emerald-500/25 text-emerald-500 border border-emerald-500/30 transition"
                    title="AnyDesk Remote Control & Audio Share"
                  >
                    <MousePointer2 size={14} />
                  </button>
                  <button
                    onClick={() => startChatLiveMedia("screen")}
                    className="hidden sm:inline-flex p-2 rounded-xl bg-slate-900/5 hover:bg-slate-900/10 dark:bg-white/8 dark:hover:bg-white/14 border border-slate-900/10 dark:border-white/12 transition"
                    title="Share Screen in Chat"
                  >
                    <Monitor size={14} />
                  </button>
                  <button
                    onClick={() => startChatLiveMedia("camera")}
                    className="hidden sm:inline-flex p-2 rounded-xl bg-slate-900/5 hover:bg-slate-900/10 dark:bg-white/8 dark:hover:bg-white/14 border border-slate-900/10 dark:border-white/12 transition"
                    title="Start Video Call in Chat"
                  >
                    <Video size={14} />
                  </button>
                  <button
                    onClick={() => setInfoDrawerOpen((v) => !v)}
                    className={`p-2 rounded-xl border transition ${
                      infoDrawerOpen
                        ? "bg-slate-900 text-white dark:bg-white dark:text-zinc-950 border-transparent"
                        : "bg-slate-900/5 hover:bg-slate-900/10 dark:bg-white/8 dark:hover:bg-white/14 border-slate-900/10 dark:border-white/12"
                    }`}
                    title="Chat Info"
                  >
                    <Info size={14} />
                  </button>
                </div>
              </div>

              {/* Search in Chat Bar */}
              {chatSearchOpen && (
                <div className="px-4 py-2 border-b border-slate-900/10 dark:border-white/10 bg-white/85 dark:bg-zinc-950/85 backdrop-blur-xl flex items-center gap-2">
                  <Search size={13} className="text-slate-400" />
                  <input
                    value={chatSearchQuery}
                    onChange={(e) => setChatSearchQuery(e.target.value)}
                    placeholder="Search messages, files, polls..."
                    className="flex-1 bg-transparent text-xs outline-none"
                    autoFocus
                  />
                  <span className="text-[10px] font-mono text-slate-400">
                    {visibleMessages.length} results
                  </span>
                  <button onClick={() => { setChatSearchOpen(false); setChatSearchQuery(""); }}>
                    <X size={13} />
                  </button>
                </div>
              )}

              {/* Pinned Message Banner */}
              {threadMeta.pinnedMessage && (
                <div className="px-4 py-2 border-b border-slate-900/10 dark:border-white/10 bg-white/85 dark:bg-zinc-950/85 backdrop-blur-xl flex items-center justify-between gap-2 text-xs">
                  <button
                    onClick={() => jumpToMessage(threadMeta.pinnedMessage!.id)}
                    className="flex items-center gap-2 min-w-0 text-left"
                  >
                    <Pin size={13} className="text-emerald-500 shrink-0" />
                    <span className="font-bold shrink-0">{threadMeta.pinnedMessage.senderName}:</span>
                    <span className="truncate opacity-80">{threadMeta.pinnedMessage.text}</span>
                  </button>
                  <button
                    onClick={() => handlePinMessage(null)}
                    className="p-1 rounded-full hover:bg-black/10 dark:hover:bg-white/10 shrink-0"
                    title="Unpin"
                  >
                    <X size={12} />
                  </button>
                </div>
              )}

              {livePreviewKind && (
                <div className="mx-4 mt-3 rounded-2xl overflow-hidden border border-white/20 bg-zinc-950/90 backdrop-blur-xl relative flex flex-wrap items-center justify-between gap-2 shrink-0 p-2">
                  <video ref={liveVideoPreviewRef} muted playsInline autoPlay className="h-20 w-36 rounded-xl object-cover bg-black" />
                  <div className="flex-1 px-2 flex flex-wrap items-center justify-between gap-2 text-white">
                    <div className="space-y-0.5">
                      <span className="text-xs font-bold uppercase tracking-wider text-red-400 animate-pulse flex items-center gap-1.5">
                        <span className="w-2 h-2 rounded-full bg-red-500" />
                        {livePreviewKind === "remote"
                          ? `Remote Control • CODE: ${activeRemoteCode}`
                          : `Live ${livePreviewKind}`}
                      </span>
                      {livePreviewKind === "remote" && (
                        <div className="flex flex-wrap items-center gap-2 text-[10px]">
                          <span className={agentConnected ? "text-emerald-400 font-bold" : "text-amber-300"}>
                            {agentConnected
                              ? "Windows OS Agent Connected (Mouse/Keyboard/Clipboard Active)"
                              : "Browser Mode (Run agent for full OS mouse/keyboard)"}
                          </span>
                          {!agentConnected && (
                            <>
                              <a
                                href="/PadX-Remote-Agent.bat"
                                download="PadX-Remote-Agent.bat"
                                className="px-2 py-0.5 rounded-lg bg-emerald-500 hover:bg-emerald-600 text-white font-bold"
                              >
                                1-Click Windows Setup (.bat)
                              </a>
                              <button
                                onClick={() => {
                                  if (!activeThread) return;
                                  const t = activeThread;
                                  try {
                                    agentWsRef.current?.close();
                                    const ws = new WebSocket("ws://127.0.0.1:8765");
                                    agentWsRef.current = ws;
                                    ws.onopen = () => {
                                      setAgentConnected(true);
                                      toast("Windows OS Agent Connected!", "success");
                                    };
                                    ws.onclose = () => setAgentConnected(false);
                                    ws.onerror = () => setAgentConnected(false);
                                    ws.onmessage = (ev) => {
                                      try {
                                        const msg = JSON.parse(String(ev.data)) as RemoteControlEvent;
                                        if (msg.type === "clipboard_copied" && msg.text) {
                                          postClipboardToChat(msg.text, t).catch(() => {});
                                        }
                                      } catch {}
                                    };
                                  } catch {}
                                }}
                                className="px-2 py-0.5 rounded-lg bg-white/15 hover:bg-white/25 text-white font-bold"
                              >
                                Connect Agent
                              </button>
                            </>
                          )}
                        </div>
                      )}
                    </div>
                    <div className="flex items-center gap-1.5">
                      <button
                        onClick={toggleLiveStreamPause}
                        className={`px-2.5 py-1 rounded-xl text-[11px] font-bold flex items-center gap-1 ${
                          liveStreamPaused ? "bg-amber-500 text-black" : "bg-white/15 hover:bg-white/25 text-white"
                        }`}
                        title={liveStreamPaused ? "Resume Live Stream" : "Pause Live Stream"}
                      >
                        {liveStreamPaused ? <Play size={11} /> : <Pause size={11} />}
                        {liveStreamPaused ? "Resume Stream" : "Pause Stream"}
                      </button>
                      {livePreviewKind === "remote" && (
                        <>
                          <button
                            onClick={async () => {
                              try {
                                const txt = await navigator.clipboard.readText();
                                if (txt && activeThread) {
                                  await postClipboardToChat(txt, activeThread);
                                  toast("Clipboard posted to chat!", "success");
                                }
                              } catch {
                                toast("Allow clipboard access or run Windows Agent for auto-sync.", "info");
                              }
                            }}
                            className="px-2.5 py-1 rounded-xl bg-emerald-500/25 hover:bg-emerald-500/40 text-emerald-300 text-[11px] font-bold flex items-center gap-1"
                            title="Post current clipboard to chat"
                          >
                            <Copy size={11} /> Sync Clip
                          </button>
                          <button
                            onClick={() => {
                              const next = !remoteControlPaused;
                              setRemoteControlPaused(next);
                              remoteControlPausedRef.current = next;
                            }}
                            className={`px-2.5 py-1 rounded-xl text-[11px] font-bold flex items-center gap-1 ${
                              remoteControlPaused ? "bg-amber-500 text-black" : "bg-white/15 hover:bg-white/25 text-white"
                            }`}
                          >
                            {remoteControlPaused ? <Play size={11} /> : <Pause size={11} />}
                            {remoteControlPaused ? "Resume Control" : "Pause Control"}
                          </button>
                        </>
                      )}
                      <button
                        onClick={stopChatLiveMedia}
                        className="p-1.5 rounded-full bg-red-500/25 hover:bg-red-500/40 text-red-300"
                        title="Stop Live Stream"
                      >
                        <X size={14} />
                      </button>
                    </div>
                  </div>
                </div>
              )}

              {/* Message Stream */}
              <div className="flex-1 overflow-y-auto p-4 space-y-3">
                {visibleMessages.map((m) => {
                  const isMine = m.senderId === localDevice.deviceId;
                  const isStarred = (m.starredBy || []).includes(localDevice.deviceId);
                  const reactionCounts = Object.values(m.reactions || {}).reduce<Record<string, number>>(
                    (acc, emo) => {
                      acc[emo] = (acc[emo] || 0) + 1;
                      return acc;
                    },
                    {}
                  );
                  const isSeenByOther = (m.seenBy || []).some((id) => id !== localDevice.deviceId);

                  const timeStr = format(new Date(m.createdAt), "HH:mm");
                  const incomingBubbleClass =
                    "bg-white/90 dark:bg-zinc-900/86 backdrop-blur-xl border-slate-900/10 dark:border-white/12 text-slate-900 dark:text-zinc-100 shadow-md";

                  return (
                    <div
                      id={`msg-${m.id}`}
                      key={m.id}
                      className={`flex flex-col group transition-all rounded-2xl ${
                        isMine ? "items-end" : "items-start"
                      } ${highlightedMsgId === m.id ? "ring-2 ring-emerald-400/70 bg-emerald-500/10 p-1" : ""}`}
                    >
                      {(!isMine && activeThread.kind === "room") || m.forwarded ? (
                        <span className="text-[10px] font-semibold text-slate-200 drop-shadow px-1.5 mb-0.5 flex items-center gap-1.5">
                          {!isMine && activeThread.kind === "room" && <span>{m.senderName}</span>}
                          {m.forwarded && <span className="italic opacity-80">Forwarded</span>}
                        </span>
                      ) : null}

                      <div className={`flex items-end gap-1.5 max-w-full ${isMine ? "flex-row-reverse" : "flex-row"}`}>
                        {/* Bubble */}
                        <div className="relative max-w-xs sm:max-w-md">
                          {m.deleted ? (
                            <div className={`rounded-2xl px-3.5 py-2 text-xs italic opacity-75 border ${incomingBubbleClass}`}>
                              This message was deleted
                            </div>
                          ) : (
                            <div className="space-y-1">
                              {/* Quoted Reply Header */}
                              {m.replyTo && (
                                <button
                                  onClick={() => jumpToMessage(m.replyTo!.id)}
                                  className="w-full text-left px-3 py-1.5 rounded-xl bg-black/25 border-l-2 border-emerald-400 text-[11px] backdrop-blur-md text-white"
                                >
                                  <p className="font-bold text-emerald-300 truncate">{m.replyTo.senderName}</p>
                                  <p className="truncate opacity-85">{m.replyTo.text}</p>
                                </button>
                              )}

                              {m.type === "image" && m.mediaUrl ? (
                                <div className={`rounded-2xl overflow-hidden border shadow-md relative ${incomingBubbleClass}`}>
                                  <img
                                    src={m.mediaUrl}
                                    alt={m.fileName || "Image"}
                                    className="max-h-64 w-full object-contain bg-black/20"
                                  />
                                  <a
                                    href={m.mediaUrl}
                                    download={m.fileName || "image.jpg"}
                                    className="absolute bottom-2 right-2 p-2 rounded-full bg-black/60 hover:bg-black/80 text-white"
                                    title="Save image"
                                  >
                                    <Download size={13} />
                                  </a>
                                </div>
                              ) : m.type === "audio" && m.mediaUrl ? (
                                <div className={`rounded-2xl p-2.5 border shadow-md ${incomingBubbleClass}`}>
                                  <audio src={m.mediaUrl} controls className="h-8 w-56" />
                                </div>
                              ) : m.type === "remote" ? (
                                <div
                                  className={`w-72 rounded-3xl p-4 border shadow-lg space-y-3 ${
                                    isMine ? accentTheme.myBubbleClass : incomingBubbleClass
                                  }`}
                                >
                                  <div className="flex items-center gap-3">
                                    <div className="w-10 h-10 rounded-2xl bg-emerald-500/20 border border-emerald-400/30 text-emerald-400 flex items-center justify-center shrink-0">
                                      <MousePointer2 size={18} />
                                    </div>
                                    <div className="min-w-0 flex-1">
                                      <p className="text-sm font-extrabold truncate">
                                        {m.fileName || "AnyDesk Remote Session"}
                                      </p>
                                      <div className="flex items-center gap-1.5 mt-0.5">
                                        <span className="px-2 py-0.5 rounded-full bg-black/20 font-mono text-[10px] font-bold">
                                          {m.dropCode}
                                        </span>
                                        <span className="text-[10px] opacity-75">Audio + Control</span>
                                      </div>
                                    </div>
                                  </div>
                                  {!isMine && m.dropCode && (
                                    <button
                                      onClick={() =>
                                        setRemoteViewer({
                                          code: m.dropCode!,
                                          title: `${m.senderName} • Remote Screen`,
                                        })
                                      }
                                      className="w-full py-2 px-3 rounded-2xl bg-emerald-500 hover:bg-emerald-600 text-white text-xs font-extrabold flex items-center justify-center gap-1.5 shadow-sm transition active:scale-[0.98]"
                                    >
                                      <MousePointer2 size={13} /> Control Screen
                                    </button>
                                  )}
                                  <div className="flex items-center justify-end gap-1 opacity-70 text-[9px] font-mono">
                                    <span>{timeStr}</span>
                                  </div>
                                </div>
                              ) : m.type === "live" ? (
                                <div
                                  className={`w-68 rounded-3xl p-4 border shadow-lg space-y-3 ${
                                    isMine ? accentTheme.myBubbleClass : incomingBubbleClass
                                  }`}
                                >
                                  <div className="flex items-center gap-3">
                                    <div className="w-10 h-10 rounded-2xl bg-red-500/20 border border-red-400/30 text-red-400 flex items-center justify-center shrink-0">
                                      <Video size={18} />
                                    </div>
                                    <div className="min-w-0 flex-1">
                                      <p className="text-xs font-extrabold flex items-center gap-1.5 truncate">
                                        <span className="w-2 h-2 rounded-full bg-red-500 animate-pulse shrink-0" />
                                        {m.fileName || "Live Stream"}
                                      </p>
                                      <p className="text-[10px] font-mono opacity-75 mt-0.5">
                                        CODE: {m.dropCode}
                                      </p>
                                    </div>
                                  </div>
                                  {!isMine && m.dropCode && (
                                    <button
                                      onClick={() => router.push(`/drop/${m.dropCode}`)}
                                      className="w-full py-2 px-3 rounded-2xl bg-emerald-500 hover:bg-emerald-600 text-white text-xs font-extrabold transition"
                                    >
                                      Watch Live
                                    </button>
                                  )}
                                  <div className="flex items-center justify-end gap-1 opacity-70 text-[9px] font-mono">
                                    <span>{timeStr}</span>
                                  </div>
                                </div>
                              ) : m.type === "poll" && m.pollOptions ? (
                                <div
                                  className={`w-72 rounded-3xl p-4 border shadow-lg space-y-3 ${
                                    isMine ? accentTheme.myBubbleClass : incomingBubbleClass
                                  }`}
                                >
                                  <div className="flex items-start gap-2.5">
                                    <div className="p-2 rounded-xl bg-amber-500/20 text-amber-400 shrink-0">
                                      <BarChart2 size={15} />
                                    </div>
                                    <p className="text-xs font-extrabold leading-snug pt-0.5">{m.pollQuestion}</p>
                                  </div>
                                  <div className="space-y-1.5">
                                    {(() => {
                                      const totalVotes = m.pollOptions.reduce((s, o) => s + o.votes.length, 0);
                                      return m.pollOptions.map((opt, idx) => {
                                        const voted = opt.votes.includes(localDevice.deviceId);
                                        const pct = totalVotes ? Math.round((opt.votes.length / totalVotes) * 100) : 0;
                                        return (
                                          <button
                                            key={idx}
                                            onClick={() => handleVotePoll(m, idx)}
                                            className={`w-full text-left p-2.5 rounded-2xl border text-[11px] relative overflow-hidden transition ${
                                              voted ? "border-current/60 bg-white/15 font-bold" : "border-current/15 bg-black/10"
                                            }`}
                                          >
                                            <div
                                              className="absolute inset-y-0 left-0 bg-current/15 transition-all"
                                              style={{ width: `${pct}%` }}
                                            />
                                            <div className="relative flex justify-between gap-2">
                                              <span className="truncate flex items-center gap-1.5">
                                                {voted && <Check size={11} className="shrink-0" />}
                                                {opt.text}
                                              </span>
                                              <span className="font-mono shrink-0">{opt.votes.length} ({pct}%)</span>
                                            </div>
                                          </button>
                                        );
                                      });
                                    })()}
                                  </div>
                                  <div className="flex items-center justify-between opacity-70 text-[9px] font-mono">
                                    <span>{m.pollOptions.reduce((s, o) => s + o.votes.length, 0)} votes</span>
                                    <span>{timeStr}</span>
                                  </div>
                                </div>
                              ) : m.type === "drop" && isImageDropMessage(m) ? (
                                (() => {
                                  const code = m.dropCode || "";
                                  const crispUrl = code ? downloadedDrops[code] : undefined;
                                  const progress = code ? downloadingDrops[code] : undefined;
                                  const previewSrc = crispUrl || m.thumbUrl;
                                  return (
                                    <div className={`relative w-64 rounded-2xl overflow-hidden border shadow-md bg-black/30 ${incomingBubbleClass}`}>
                                      {previewSrc ? (
                                        <img
                                          src={previewSrc}
                                          alt={m.fileName || "Shared image"}
                                          className={`w-full max-h-64 object-cover transition-all duration-300 ${
                                            crispUrl ? "blur-0 scale-100" : "blur-lg scale-110 brightness-75"
                                          }`}
                                        />
                                      ) : (
                                        <div className="h-44 w-full bg-slate-800/70 backdrop-blur-md flex items-center justify-center" />
                                      )}

                                      {!crispUrl && (
                                        <button
                                          onClick={() => downloadDropImageInChat(m)}
                                          disabled={progress !== undefined}
                                          className="absolute inset-0 m-auto w-fit h-fit px-4 py-2 rounded-full bg-black/70 hover:bg-black/85 backdrop-blur-md border border-white/25 text-white text-xs font-bold flex items-center gap-2 shadow-lg transition"
                                        >
                                          {progress !== undefined ? (
                                            <>
                                              <Loader2 size={15} className="animate-spin" />
                                              <span>{progress > 0 ? `${progress}%` : "Connecting..."}</span>
                                            </>
                                          ) : (
                                            <>
                                              <Download size={15} />
                                              <span>{m.fileSize ? formatSize(m.fileSize) : "Download"}</span>
                                            </>
                                          )}
                                        </button>
                                      )}

                                      {crispUrl && (
                                        <a
                                          href={crispUrl}
                                          download={m.fileName || `image-${code}.png`}
                                          title="Save image"
                                          className="absolute bottom-2 right-2 p-2 rounded-full bg-black/60 hover:bg-black/80 backdrop-blur-md border border-white/20 text-white shadow transition"
                                        >
                                          <Download size={14} />
                                        </a>
                                      )}
                                    </div>
                                  );
                                })()
                              ) : m.type === "drop" ? (
                                <div
                                  className={`w-72 rounded-3xl p-4 border shadow-lg space-y-3 ${
                                    isMine ? accentTheme.myBubbleClass : incomingBubbleClass
                                  }`}
                                >
                                  <div className="flex items-center gap-3">
                                    <div className="w-10 h-10 rounded-2xl bg-sky-500/20 border border-sky-400/30 text-sky-400 flex items-center justify-center shrink-0">
                                      <FileText size={18} />
                                    </div>
                                    <div className="min-w-0 flex-1">
                                      <p className="text-sm font-extrabold truncate">{m.fileName}</p>
                                      <div className="flex items-center gap-1.5 mt-0.5 text-[10px] font-mono opacity-80">
                                        {m.fileSize ? <span>{formatSize(m.fileSize)}</span> : null}
                                        <span>•</span>
                                        <span className="px-1.5 py-0.5 rounded bg-black/20 font-bold">{m.dropCode}</span>
                                      </div>
                                    </div>
                                  </div>
                                  {!isMine && m.dropCode && (
                                    <button
                                      onClick={() => router.push(`/drop/${m.dropCode}`)}
                                      className="w-full py-2 px-3 rounded-2xl bg-emerald-500 hover:bg-emerald-600 text-white text-xs font-extrabold flex items-center justify-center gap-1.5 shadow-sm transition active:scale-[0.98]"
                                    >
                                      <Download size={13} /> Download File
                                    </button>
                                  )}
                                  <div className="flex items-center justify-end gap-1 opacity-70 text-[9px] font-mono">
                                    <span>{timeStr}</span>
                                  </div>
                                </div>
                              ) : (
                                <div
                                  className={`rounded-2xl px-4 py-2.5 text-sm leading-relaxed whitespace-pre-wrap break-words border shadow-md ${
                                    isMine
                                      ? `${accentTheme.myBubbleClass} rounded-tr-sm`
                                      : `${incomingBubbleClass} rounded-tl-sm`
                                  }`}
                                >
                                  {renderFormattedText(m.text || "")}
                                  <div className="flex items-center justify-end gap-1 mt-1 opacity-70 text-[9px] font-mono">
                                    {isStarred && <Star size={9} className="text-amber-400 fill-amber-400" />}
                                    {m.edited && <span>(edited)</span>}
                                    <span>{timeStr}</span>
                                    {isMine && (
                                      isSeenByOther ? (
                                        <CheckCheck size={12} className="text-sky-300" />
                                      ) : (
                                        <Check size={12} />
                                      )
                                    )}
                                  </div>
                                </div>
                              )}
                            </div>
                          )}

                          {/* Reactions Bar */}
                          {Object.keys(reactionCounts).length > 0 && !m.deleted && (
                            <div className={`flex flex-wrap gap-1 mt-1 ${isMine ? "justify-end" : "justify-start"}`}>
                              {Object.entries(reactionCounts).map(([emo, count]) => (
                                <button
                                  key={emo}
                                  onClick={() => handleReact(m, emo)}
                                  className={`px-1.5 py-0.5 rounded-full text-[11px] glass-frosted border ${
                                    m.reactions?.[localDevice.deviceId] === emo
                                      ? "border-emerald-400 bg-emerald-500/20"
                                      : "border-white/15"
                                  }`}
                                >
                                  {emo} {count > 1 ? count : ""}
                                </button>
                              ))}
                            </div>
                          )}

                          {/* Quick Reaction Picker */}
                          {reactingMsgId === m.id && (
                            <div
                              className={`absolute -top-10 ${
                                isMine ? "right-0" : "left-0"
                              } z-20 flex items-center gap-1 px-2 py-1 rounded-full glass-frosted border border-white/20 shadow-xl`}
                            >
                              {REACTION_EMOJIS.map((emo) => (
                                <button
                                  key={emo}
                                  onClick={() => handleReact(m, emo)}
                                  className="hover:scale-125 transition text-sm px-0.5"
                                >
                                  {emo}
                                </button>
                              ))}
                            </div>
                          )}
                        </div>

                        {/* Hover Message Actions */}
                        {!m.deleted && (
                          <div className="opacity-0 group-hover:opacity-100 transition-opacity flex items-center gap-0.5 p-1 rounded-xl bg-white/88 dark:bg-zinc-900/88 backdrop-blur-xl border border-slate-900/10 dark:border-white/15 shadow-lg shrink-0">
                            <button
                              onClick={() => setReactingMsgId(reactingMsgId === m.id ? null : m.id)}
                              className="p-1 rounded-lg hover:bg-white/10"
                              title="React"
                            >
                              <Smile size={12} />
                            </button>
                            <button
                              onClick={() => setReplyingTo(m)}
                              className="p-1 rounded-lg hover:bg-white/10"
                              title="Reply"
                            >
                              <Reply size={12} />
                            </button>
                            <button
                              onClick={() => setForwardingMsg(m)}
                              className="p-1 rounded-lg hover:bg-white/10"
                              title="Forward"
                            >
                              <Forward size={12} />
                            </button>
                            <button
                              onClick={() => handleToggleStar(m)}
                              className="p-1 rounded-lg hover:bg-white/10"
                              title={isStarred ? "Unstar" : "Star"}
                            >
                              <Star size={12} className={isStarred ? "text-amber-400 fill-amber-400" : ""} />
                            </button>
                            <button
                              onClick={() => handlePinMessage(m)}
                              className="p-1 rounded-lg hover:bg-white/10"
                              title="Pin Message"
                            >
                              <Pin size={12} />
                            </button>
                            {isMine && m.type === "text" && (
                              <button
                                onClick={() => {
                                  setEditingMsg(m);
                                  setTextInput(m.text || "");
                                }}
                                className="p-1 rounded-lg hover:bg-white/10"
                                title="Edit"
                              >
                                <Pencil size={12} />
                              </button>
                            )}
                            {m.type === "text" && (
                              <button
                                onClick={() => {
                                  navigator.clipboard.writeText(m.text || "");
                                  toast("Copied!", "success");
                                }}
                                className="p-1 rounded-lg hover:bg-white/10"
                                title="Copy"
                              >
                                <Copy size={12} />
                              </button>
                            )}
                            <button
                              onClick={() =>
                                isMine ? handleDeleteForEveryone(m) : hideMessageLocally(m.id)
                              }
                              className="p-1 rounded-lg hover:bg-red-500/20 text-red-400"
                              title={isMine ? "Delete for everyone" : "Delete for me"}
                            >
                              <Trash2 size={12} />
                            </button>
                          </div>
                        )}
                      </div>
                    </div>
                  );
                })}
                <div ref={messagesEndRef} />
              </div>

              {/* Reply / Edit Preview Bar */}
              {(replyingTo || editingMsg) && (
                <div className="mx-3 mb-1.5 px-3.5 py-2 rounded-2xl bg-white/88 dark:bg-zinc-900/88 backdrop-blur-2xl border border-slate-900/10 dark:border-white/15 flex items-center justify-between gap-2 text-xs shadow-lg">
                  <div className="min-w-0 border-l-2 border-emerald-500 pl-2.5">
                    <p className="font-bold text-emerald-500 text-[11px]">
                      {editingMsg
                        ? "Editing message"
                        : `Replying to ${replyingTo?.senderId === localDevice.deviceId ? "You" : replyingTo?.senderName}`}
                    </p>
                    <p className="truncate opacity-75">
                      {(editingMsg || replyingTo)?.text || (editingMsg || replyingTo)?.fileName || "Media"}
                    </p>
                  </div>
                  <button
                    onClick={() => {
                      setReplyingTo(null);
                      setEditingMsg(null);
                      if (editingMsg) setTextInput("");
                    }}
                    className="p-1 rounded-full hover:bg-black/10 dark:hover:bg-white/10"
                  >
                    <X size={13} />
                  </button>
                </div>
              )}

              {/* Emoji & Attachment Popovers */}
              {showEmojiPicker && (
                <div className="mx-3 mb-2 p-2.5 rounded-2xl bg-white/92 dark:bg-zinc-900/92 backdrop-blur-2xl border border-slate-900/12 dark:border-white/15 grid grid-cols-8 gap-1.5 w-fit shadow-2xl">
                  {QUICK_EMOJIS.map((emo) => (
                    <button
                      key={emo}
                      type="button"
                      onClick={() => setTextInput((prev) => prev + emo)}
                      className="text-lg hover:scale-125 transition p-1"
                    >
                      {emo}
                    </button>
                  ))}
                </div>
              )}

              {showAttachMenu && (
                <div className="mx-3 mb-2 p-2 rounded-2xl bg-white/92 dark:bg-zinc-900/92 backdrop-blur-2xl border border-slate-900/12 dark:border-white/15 grid grid-cols-2 sm:grid-cols-5 gap-1.5 w-fit shadow-2xl">
                  <button
                    type="button"
                    onClick={() => {
                      setShowAttachMenu(false);
                      imageInputRef.current?.click();
                    }}
                    className="px-3 py-2 rounded-xl bg-slate-900/5 hover:bg-slate-900/10 dark:bg-white/8 dark:hover:bg-white/14 text-xs font-bold flex items-center gap-1.5"
                  >
                    <ImageIcon size={14} className="text-emerald-500" /> Photo
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setShowAttachMenu(false);
                      fileInputRef.current?.click();
                    }}
                    className="px-3 py-2 rounded-xl bg-slate-900/5 hover:bg-slate-900/10 dark:bg-white/8 dark:hover:bg-white/14 text-xs font-bold flex items-center gap-1.5"
                  >
                    <FileText size={14} className="text-sky-400" /> Document
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setShowAttachMenu(false);
                      setPollModalOpen(true);
                    }}
                    className="px-3 py-2 rounded-xl bg-slate-900/5 hover:bg-slate-900/10 dark:bg-white/8 dark:hover:bg-white/14 text-xs font-bold flex items-center gap-1.5"
                  >
                    <BarChart2 size={14} className="text-amber-400" /> Poll
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setShowAttachMenu(false);
                      startChatLiveMedia("screen");
                    }}
                    className="px-3 py-2 rounded-xl bg-slate-900/5 hover:bg-slate-900/10 dark:bg-white/8 dark:hover:bg-white/14 text-xs font-bold flex items-center gap-1.5"
                  >
                    <Monitor size={14} className="text-indigo-400" /> Screen
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setShowAttachMenu(false);
                      startChatLiveMedia("camera");
                    }}
                    className="px-3 py-2 rounded-xl bg-slate-900/5 hover:bg-slate-900/10 dark:bg-white/8 dark:hover:bg-white/14 text-xs font-bold flex items-center gap-1.5"
                  >
                    <Video size={14} className="text-rose-400" /> Camera
                  </button>
                </div>
              )}

              {/* Floating Frosted Pill Composer */}
              <form
                onSubmit={handleSendText}
                className="mx-3 mb-3 px-3 py-2 rounded-3xl border border-slate-900/10 dark:border-white/15 bg-white/85 dark:bg-zinc-950/82 backdrop-blur-2xl backdrop-saturate-150 shadow-xl flex items-center gap-1.5 shrink-0"
              >
                <input
                  ref={fileInputRef}
                  type="file"
                  className="hidden"
                  onChange={(e) => {
                    const f = e.target.files?.[0];
                    if (f) handleSendFileInChat(f);
                    e.target.value = "";
                  }}
                />
                <input
                  ref={imageInputRef}
                  type="file"
                  accept="image/*"
                  className="hidden"
                  onChange={(e) => {
                    const f = e.target.files?.[0];
                    if (f) handleSendFileInChat(f);
                    e.target.value = "";
                  }}
                />
                <button
                  type="button"
                  onClick={() => {
                    setShowEmojiPicker((v) => !v);
                    setShowAttachMenu(false);
                  }}
                  className="p-2.5 rounded-2xl glass-clear hover:glass-frosted border border-slate-300/70 dark:border-white/15 shrink-0"
                  title="Emoji"
                >
                  <Smile size={16} />
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setShowAttachMenu((v) => !v);
                    setShowEmojiPicker(false);
                  }}
                  className="p-2.5 rounded-2xl glass-clear hover:glass-frosted border border-slate-300/70 dark:border-white/15 shrink-0"
                  title="Attach"
                >
                  <Paperclip size={16} />
                </button>
                <button
                  type="button"
                  onClick={toggleVoiceNote}
                  className={`p-2.5 rounded-2xl border shrink-0 transition ${
                    recordingVoice
                      ? "bg-red-500 text-white border-red-500 animate-pulse"
                      : "glass-clear hover:glass-frosted border-slate-300/70 dark:border-white/15"
                  }`}
                  title={recordingVoice ? "Stop & Send Voice Note" : "Record Voice Note"}
                >
                  {recordingVoice ? <StopIcon size={16} /> : <Mic size={16} />}
                </button>
                <input
                  value={textInput}
                  onChange={(e) => {
                    setTextInput(e.target.value);
                    notifyTyping();
                  }}
                  onPaste={(e) => {
                    const items = Array.from(e.clipboardData?.items || []);
                    const imgItem = items.find((it) => it.type.startsWith("image/"));
                    if (imgItem) {
                      const file = imgItem.getAsFile();
                      if (file) {
                        e.preventDefault();
                        sendInlineImage(file);
                      }
                    }
                  }}
                  placeholder="Type a message, paste image, or drop file..."
                  className="flex-1 px-4 py-2.5 rounded-2xl bg-slate-900/5 dark:bg-white/8 border border-slate-900/12 dark:border-white/15 text-sm outline-none"
                />
                <button
                  type="submit"
                  className={`p-2.5 rounded-2xl font-bold shrink-0 shadow-sm transition ${accentTheme.accentBadgeClass}`}
                  title="Send"
                >
                  <Send size={16} />
                </button>
              </form>
            </>
          )}
        </main>

        {/* Right Contact / Room Info Drawer */}
        {activeThread && (
          <ChatInfoDrawer
            open={infoDrawerOpen}
            onClose={() => setInfoDrawerOpen(false)}
            thread={activeThread}
            isOnline={activeThread.kind === "device" ? onlineMap[activeThread.id] : undefined}
            localDeviceId={localDevice.deviceId}
            messages={messages}
            downloadedDrops={downloadedDrops}
            isMuted={mutedThreads.includes(activeKey)}
            isPinned={pinnedThreads.includes(activeKey)}
            disappearingSeconds={threadMeta.disappearingSeconds || 0}
            onToggleMute={() => toggleMuteThread(activeKey)}
            onTogglePin={() => togglePinThread(activeKey)}
            onChangeDisappearing={async (secs) => {
              await setDoc(
                doc(db, "files", getThreadDocKey(activeThread)),
                { disappearingSeconds: secs },
                { merge: true }
              );
              toast(secs ? `Disappearing messages set to ${secs / 60}m` : "Disappearing messages off", "info");
            }}
            onOpenTheme={() => setThemeModalMode("thread")}
            onClearLocalChat={() => {
              const allIds = messages.map((m) => m.id);
              const next = Array.from(new Set([...hiddenMsgIds, ...allIds]));
              setHiddenMsgIds(next);
              localStorage.setItem("padx_connect_hidden_msgs", JSON.stringify(next));
              toast("Chat cleared locally.", "info");
            }}
            onRemoveThread={() => {
              if (activeThread.kind === "device") {
                setPairedDevices(removePairedDevice(activeThread.id));
              } else {
                const next = rooms.filter((r) => r !== activeThread.id);
                setRooms(next);
                localStorage.setItem("padx_connect_rooms", JSON.stringify(next));
              }
              setActiveThread(null);
              setInfoDrawerOpen(false);
            }}
            onJumpToMessage={(id) => {
              jumpToMessage(id);
            }}
            onOpenDrop={(code) => router.push(`/drop/${code}`)}
          />
        )}
      </div>

      {/* Modals */}
      <ConnectThemeModal
        open={themeModalMode !== null}
        mode={themeModalMode || "global"}
        threadName={activeThread?.name}
        globalConfig={globalBg}
        threadConfig={activeThreadTheme}
        onClose={() => setThemeModalMode(null)}
        onChangeGlobal={updateGlobalBg}
        onChangeThread={(next) => activeKey && updateThreadTheme(activeKey, next)}
        onResetThread={() => activeKey && resetThreadTheme(activeKey)}
      />

      <PollModal
        open={pollModalOpen}
        onClose={() => setPollModalOpen(false)}
        onSubmit={handleSendPoll}
      />

      <ForwardModal
        open={forwardingMsg !== null}
        devices={pairedDevices}
        rooms={rooms}
        onClose={() => setForwardingMsg(null)}
        onSelectTarget={handleForwardToTarget}
      />

      <RemoteDesktopModal
        open={remoteViewer !== null}
        dropCode={remoteViewer?.code || ""}
        title={remoteViewer?.title}
        onClose={() => setRemoteViewer(null)}
        onRemoteClipboardReceived={(text) => {
          toast(`Copied from remote: "${text.slice(0, 40)}"`, "info");
        }}
      />
    </div>
  );
}
