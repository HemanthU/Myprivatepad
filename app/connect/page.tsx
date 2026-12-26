"use client";

import React, { useEffect, useRef, useState } from "react";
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
} from "firebase/firestore";
import { db } from "@/lib/firebase";
import ThemeToggle from "@/components/ThemeToggle";
import PadXLogo from "@/components/ui/PadXLogo";
import {
  PairedDevice,
  getOrCreateLocalDevice,
  getPairedDevices,
  upsertPairedDevice,
  isDeviceOnline,
} from "@/lib/dropDevices";
import { DROP_ICE_SERVERS, formatSize } from "@/lib/fileUtils";
import { useToast } from "@/hooks/useToast";
import { formatDistanceToNow } from "date-fns";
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
} from "lucide-react";

interface ChatMessage {
  id: string;
  senderId: string;
  senderName: string;
  type: "text" | "drop";
  text?: string;
  dropCode?: string;
  fileName?: string;
  fileSize?: number;
  createdAt: string;
}

type ActiveThread =
  | { kind: "device"; id: string; name: string }
  | { kind: "room"; id: string; name: string };

export default function PadXConnectPage() {
  const router = useRouter();
  const { toast } = useToast();

  const [localDevice, setLocalDevice] = useState({ deviceId: "", deviceName: "PadX Device" });
  const [pairedDevices, setPairedDevices] = useState<PairedDevice[]>([]);
  const [rooms, setRooms] = useState<string[]>([]);
  const [onlineMap, setOnlineMap] = useState<Record<string, boolean>>({});
  const [activeThread, setActiveThread] = useState<ActiveThread | null>(null);
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [textInput, setTextInput] = useState("");
  const [newRoomInput, setNewRoomInput] = useState("");
  const [pairInput, setPairInput] = useState("");
  const [showAddBar, setShowAddBar] = useState<"pair" | "room" | null>(null);

  const fileInputRef = useRef<HTMLInputElement>(null);
  const messagesEndRef = useRef<HTMLDivElement>(null);
  const activePeersRef = useRef<RTCPeerConnection[]>([]);

  useEffect(() => {
    const dev = getOrCreateLocalDevice();
    setLocalDevice(dev);
    const saved = getPairedDevices();
    setPairedDevices(saved);
    try {
      const savedRooms = JSON.parse(localStorage.getItem("padx_connect_rooms") || "[]");
      if (Array.isArray(savedRooms)) setRooms(savedRooms);
    } catch {}

    return () => {
      activePeersRef.current.forEach((pc) => pc.close());
    };
  }, []);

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

  // Listen to messages for active thread
  useEffect(() => {
    if (!activeThread || !localDevice.deviceId) {
      setMessages([]);
      return;
    }

    const docKey =
      activeThread.kind === "device"
        ? `connect_${[localDevice.deviceId, activeThread.id].sort().join("__")}`
        : `drop_room_${activeThread.id}`;

    const q = query(
      collection(db, "files", docKey, "messages"),
      orderBy("createdAt", "asc"),
      limit(100)
    );
    const unsub = onSnapshot(q, (snap) => {
      const list = snap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<ChatMessage, "id">) }));
      setMessages(list);
      setTimeout(() => messagesEndRef.current?.scrollIntoView({ behavior: "smooth" }), 50);
    });
    return () => unsub();
  }, [activeThread, localDevice.deviceId]);

  const getThreadDocKey = (thread: ActiveThread) =>
    thread.kind === "device"
      ? `connect_${[localDevice.deviceId, thread.id].sort().join("__")}`
      : `drop_room_${thread.id}`;

  const handleSendText = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeThread || !textInput.trim()) return;
    const msg = textInput.trim();
    setTextInput("");
    const docKey = getThreadDocKey(activeThread);
    await addDoc(collection(db, "files", docKey, "messages"), {
      senderId: localDevice.deviceId,
      senderName: localDevice.deviceName,
      type: "text",
      text: msg,
      createdAt: new Date().toISOString(),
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

      // Post file bubble in chat
      const docKey = getThreadDocKey(activeThread);
      await addDoc(collection(db, "files", docKey, "messages"), {
        senderId: localDevice.deviceId,
        senderName: localDevice.deviceName,
        type: "drop",
        dropCode: dropId,
        fileName: file.name,
        fileSize: file.size,
        createdAt: new Date().toISOString(),
      });
      toast(`Shared "${file.name}" in chat (Code: ${dropId})`, "info");
    } catch {
      toast("Failed to attach P2P file.", "error");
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

  return (
    <div className="h-screen bg-background text-foreground flex flex-col font-sans overflow-hidden">
      {/* Top Bar */}
      <header className="w-full px-4 sm:px-6 py-3 border-b border-slate-300/60 dark:border-white/10 glass-frosted flex items-center justify-between shrink-0 z-20">
        <div className="flex items-center gap-3">
          <button
            onClick={() => router.push("/drop")}
            className="p-1.5 rounded-full glass-clear hover:glass-frosted border border-slate-300 dark:border-white/15"
            title="Back to PadX Drop"
          >
            <ChevronLeft size={16} />
          </button>
          <div className="flex items-baseline gap-2">
            <PadXLogo size="sm" />
            <span className="text-[11px] font-black uppercase tracking-[0.25em] text-slate-500 dark:text-gray-400">
              CONNECT
            </span>
          </div>
        </div>
        <div className="flex items-center gap-2">
          <span className="hidden sm:inline-flex items-center gap-1.5 px-3 py-1 rounded-full glass-clear border border-slate-300/60 dark:border-white/15 text-xs font-bold">
            <span className="w-2 h-2 rounded-full bg-emerald-500" />
            {localDevice.deviceName}
          </span>
          <ThemeToggle />
        </div>
      </header>

      {/* Main Split Chat Layout */}
      <div className="flex-1 flex overflow-hidden">
        {/* Sidebar: Devices & Rooms */}
        <aside
          className={`w-full md:w-80 border-r border-slate-300/60 dark:border-white/10 glass-frosted flex flex-col shrink-0 ${
            activeThread ? "hidden md:flex" : "flex"
          }`}
        >
          <div className="p-3 border-b border-slate-300/50 dark:border-white/10 flex items-center gap-2">
            <button
              onClick={() => setShowAddBar(showAddBar === "pair" ? null : "pair")}
              className="flex-1 py-2 px-3 rounded-xl glass-clear hover:glass-frosted border border-slate-300/70 dark:border-white/15 text-xs font-bold flex items-center justify-center gap-1.5"
            >
              <Plus size={13} /> Pair Device
            </button>
            <button
              onClick={() => setShowAddBar(showAddBar === "room" ? null : "room")}
              className="flex-1 py-2 px-3 rounded-xl glass-clear hover:glass-frosted border border-slate-300/70 dark:border-white/15 text-xs font-bold flex items-center justify-center gap-1.5"
            >
              <Users size={13} /> Join Room
            </button>
          </div>

          {showAddBar === "pair" && (
            <form onSubmit={handleQuickPair} className="p-3 border-b border-white/10 flex gap-2">
              <input
                value={pairInput}
                onChange={(e) => setPairInput(e.target.value.toUpperCase())}
                placeholder="Pair Code"
                className="flex-1 px-3 py-1.5 rounded-xl glass-clear border border-slate-300 dark:border-white/20 text-xs font-mono uppercase outline-none"
              />
              <button type="submit" className="px-3 py-1.5 rounded-xl bg-slate-900 text-white dark:bg-white dark:text-black text-xs font-bold">
                Link
              </button>
            </form>
          )}

          {showAddBar === "room" && (
            <form onSubmit={handleAddRoom} className="p-3 border-b border-white/10 flex gap-2">
              <input
                value={newRoomInput}
                onChange={(e) => setNewRoomInput(e.target.value.toUpperCase())}
                placeholder="Room (e.g. TEAM1)"
                className="flex-1 px-3 py-1.5 rounded-xl glass-clear border border-slate-300 dark:border-white/20 text-xs font-mono uppercase outline-none"
              />
              <button type="submit" className="px-3 py-1.5 rounded-xl bg-slate-900 text-white dark:bg-white dark:text-black text-xs font-bold">
                Join
              </button>
            </form>
          )}

          <div className="flex-1 overflow-y-auto p-2.5 space-y-1.5">
            <p className="px-2 pt-1 text-[10px] font-mono uppercase tracking-wider text-slate-500 dark:text-gray-400">
              Paired Devices
            </p>
            {pairedDevices.length === 0 ? (
              <p className="px-2 py-2 text-xs text-slate-500 dark:text-gray-400">No paired devices</p>
            ) : (
              pairedDevices.map((d) => (
                <button
                  key={d.deviceId}
                  onClick={() => setActiveThread({ kind: "device", id: d.deviceId, name: d.deviceName })}
                  className={`w-full flex items-center justify-between px-3 py-2.5 rounded-2xl text-left transition-all ${
                    activeThread?.kind === "device" && activeThread.id === d.deviceId
                      ? "bg-slate-900 text-white dark:bg-white dark:text-black shadow-md"
                      : "hover:glass-clear"
                  }`}
                >
                  <div className="flex items-center gap-2.5 min-w-0">
                    <Laptop size={15} className="shrink-0" />
                    <span className="text-xs font-bold truncate">{d.deviceName}</span>
                  </div>
                  <span
                    className={`w-2 h-2 rounded-full shrink-0 ${
                      onlineMap[d.deviceId] ? "bg-emerald-500" : "bg-slate-400/50"
                    }`}
                  />
                </button>
              ))
            )}

            <p className="px-2 pt-3 text-[10px] font-mono uppercase tracking-wider text-slate-500 dark:text-gray-400">
              Rooms
            </p>
            {rooms.length === 0 ? (
              <p className="px-2 py-2 text-xs text-slate-500 dark:text-gray-400">No rooms joined</p>
            ) : (
              rooms.map((r) => (
                <button
                  key={r}
                  onClick={() => setActiveThread({ kind: "room", id: r, name: `Room ${r}` })}
                  className={`w-full flex items-center gap-2.5 px-3 py-2.5 rounded-2xl text-left transition-all ${
                    activeThread?.kind === "room" && activeThread.id === r
                      ? "bg-slate-900 text-white dark:bg-white dark:text-black shadow-md"
                      : "hover:glass-clear"
                  }`}
                >
                  <Users size={15} className="shrink-0" />
                  <span className="text-xs font-mono font-bold truncate">#{r}</span>
                </button>
              ))
            )}
          </div>
        </aside>

        {/* Right Chat & File Transfer Stream */}
        <main className={`flex-1 flex flex-col min-w-0 ${activeThread ? "flex" : "hidden md:flex"}`}>
          {!activeThread ? (
            <div className="flex-1 flex flex-col items-center justify-center p-6 text-center gap-3 text-slate-500 dark:text-gray-400">
              <div className="w-16 h-16 rounded-3xl glass-frosted border border-slate-300/70 dark:border-white/15 flex items-center justify-center">
                <MessageSquare size={28} />
              </div>
              <p className="text-sm font-bold text-foreground">Select a Device or Room</p>
              <p className="text-xs max-w-xs">
                Send instant messages, links, code snippets, and P2P files in a WhatsApp-style thread.
              </p>
            </div>
          ) : (
            <>
              {/* Thread Header */}
              <div className="px-4 py-3 border-b border-slate-300/60 dark:border-white/10 glass-frosted flex items-center justify-between gap-3">
                <div className="flex items-center gap-2.5 min-w-0">
                  <button
                    onClick={() => setActiveThread(null)}
                    className="md:hidden p-1.5 rounded-full glass-clear border border-white/15"
                  >
                    <ChevronLeft size={16} />
                  </button>
                  <div className="min-w-0">
                    <h2 className="text-sm font-extrabold truncate">{activeThread.name}</h2>
                    <p className="text-[10px] font-mono text-slate-500 dark:text-gray-400">
                      {activeThread.kind === "device"
                        ? onlineMap[activeThread.id]
                          ? "Online"
                          : "Offline"
                        : "Shared Room"}
                    </p>
                  </div>
                </div>
                <button
                  onClick={() => fileInputRef.current?.click()}
                  className="px-3 py-1.5 rounded-xl glass-clear hover:glass-frosted border border-slate-300/70 dark:border-white/15 text-xs font-bold flex items-center gap-1.5"
                >
                  <Radio size={13} /> Drop File
                </button>
              </div>

              {/* Message Stream */}
              <div className="flex-1 overflow-y-auto p-4 space-y-3">
                {messages.map((m) => {
                  const isMine = m.senderId === localDevice.deviceId;
                  return (
                    <div
                      key={m.id}
                      className={`flex flex-col ${isMine ? "items-end" : "items-start"}`}
                    >
                      <span className="text-[10px] font-mono text-slate-400 px-1 mb-0.5">
                        {isMine ? "You" : m.senderName} •{" "}
                        {formatDistanceToNow(new Date(m.createdAt), { addSuffix: true })}
                      </span>
                      {m.type === "drop" ? (
                        <div
                          className={`max-w-xs rounded-2xl p-3.5 border shadow-sm space-y-2 ${
                            isMine
                              ? "bg-slate-900 text-white dark:bg-white dark:text-black border-transparent"
                              : "glass-frosted border-slate-300/70 dark:border-white/20"
                          }`}
                        >
                          <p className="text-xs font-bold truncate">{m.fileName}</p>
                          <p className="text-[10px] font-mono opacity-75">
                            {m.fileSize ? formatSize(m.fileSize) : ""} • CODE: {m.dropCode}
                          </p>
                          {!isMine && m.dropCode && (
                            <button
                              onClick={() => router.push(`/drop/${m.dropCode}`)}
                              className="w-full py-1.5 px-3 rounded-xl bg-emerald-500 text-white text-xs font-bold flex items-center justify-center gap-1.5"
                            >
                              <Download size={12} /> Stream File
                            </button>
                          )}
                        </div>
                      ) : (
                        <div
                          className={`max-w-xs sm:max-w-md rounded-2xl px-3.5 py-2.5 text-xs whitespace-pre-wrap break-words relative group ${
                            isMine
                              ? "bg-slate-900 text-white dark:bg-white dark:text-black"
                              : "glass-frosted border border-slate-300/70 dark:border-white/20"
                          }`}
                        >
                          {m.text}
                          <button
                            onClick={() => {
                              navigator.clipboard.writeText(m.text || "");
                              toast("Copied!", "success");
                            }}
                            className="ml-2 inline-flex opacity-60 hover:opacity-100 align-middle"
                            title="Copy"
                          >
                            <Copy size={11} />
                          </button>
                        </div>
                      )}
                    </div>
                  );
                })}
                <div ref={messagesEndRef} />
              </div>

              {/* Composer */}
              <form
                onSubmit={handleSendText}
                className="p-3 border-t border-slate-300/60 dark:border-white/10 glass-frosted flex items-center gap-2"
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
                <button
                  type="button"
                  onClick={() => fileInputRef.current?.click()}
                  className="p-2.5 rounded-2xl glass-clear hover:glass-frosted border border-slate-300/70 dark:border-white/15 shrink-0"
                  title="Send P2P File"
                >
                  <Paperclip size={16} />
                </button>
                <input
                  value={textInput}
                  onChange={(e) => setTextInput(e.target.value)}
                  placeholder="Type a message, link, or snippet..."
                  className="flex-1 px-4 py-2.5 rounded-2xl glass-clear border border-slate-300/70 dark:border-white/20 text-xs outline-none"
                />
                <button
                  type="submit"
                  disabled={!textInput.trim()}
                  className="p-2.5 rounded-2xl bg-slate-900 text-white dark:bg-white dark:text-black shrink-0 disabled:opacity-40"
                  title="Send"
                >
                  <Send size={16} />
                </button>
              </form>
            </>
          )}
        </main>
      </div>
    </div>
  );
}
