"use client";

import { useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { doc, setDoc, onSnapshot, collection, addDoc, deleteDoc } from "firebase/firestore";
import { db } from "@/lib/firebase";
import ThemeToggle from "@/components/ThemeToggle";
import ThermalReceipt from "@/components/ui/ThermalReceipt";
import QrScannerModal from "@/components/ui/QrScannerModal";
import PadXLogo from "@/components/ui/PadXLogo";
import DropNetworkPanel from "@/components/ui/DropNetworkPanel";
import DropHistoryPanel from "@/components/ui/DropHistoryPanel";
import { getOrCreateLocalDevice } from "@/lib/dropDevices";
import { addDropHistory } from "@/lib/dropHistory";
import {
  isDropMuted,
  setDropMuted,
  playDropChime,
  notifyDropEvent,
  requestDropNotificationPermission,
  acquireWakeLock,
} from "@/lib/dropAlerts";
import {
  formatSize,
  hashPasscode,
  DROP_ICE_SERVERS,
  computeSha256Hex,
  getWebRtcDiagnostics,
  collectDroppedEntries,
  packageDropBatch,
} from "@/lib/fileUtils";
import { useToast } from "@/hooks/useToast";
import {
  Radio,
  ArrowRight,
  ChevronLeft,
  Clipboard,
  UploadCloud,
  Copy,
  X,
  Lock,
  QrCode,
  FolderUp,
  Pause,
  Play,
  Laptop,
  Users,
  History,
  FileText,
  Monitor,
  Video,
  Bell,
  BellOff,
} from "lucide-react";

export default function DropHubPage() {
  const router = useRouter();
  const { toast } = useToast();
  const [mode, setMode] = useState<"receive" | "send">("receive");
  const [activeDrawer, setActiveDrawer] = useState<"devices" | "rooms" | "history" | null>(null);
  const [sendKind, setSendKind] = useState<"file" | "text" | "media">("file");
  const [textPayload, setTextPayload] = useState("");
  const [liveMediaKind, setLiveMediaKind] = useState<"screen" | "camera" | null>(null);
  const liveStreamRef = useRef<MediaStream | null>(null);
  const livePreviewRef = useRef<HTMLVideoElement>(null);
  const [code, setCode] = useState("");
  const [dropPin, setDropPin] = useState("");
  const [showQrScanner, setShowQrScanner] = useState(false);
  const [canReturn, setCanReturn] = useState(false);
  const [isPaused, setIsPaused] = useState(false);
  const [netDiag, setNetDiag] = useState<{ connectionType: string; rttMs: number | null } | null>(null);
  const [localDevice, setLocalDevice] = useState<{ deviceId: string; deviceName: string }>({
    deviceId: "",
    deviceName: "PadX Device",
  });
  const [incomingDrop, setIncomingDrop] = useState<{
    code: string;
    fromName: string;
    fileName: string;
  } | null>(null);
  const [initialPairCode, setInitialPairCode] = useState<string | null>(null);
  const [initialRoomCode, setInitialRoomCode] = useState<string | null>(null);
  const [muted, setMuted] = useState(false);
  const wakeLockRef = useRef<WakeLockSentinel | null>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const folderInputRef = useRef<HTMLInputElement>(null);
  const pausedRef = useRef(false);
  const resumeResolverRef = useRef<(() => void) | null>(null);
  const channelRef = useRef<RTCDataChannel | null>(null);

  const [dropSession, setDropSession] = useState<{
    id: string;
    file: File;
    url: string;
    status: "waiting" | "streaming" | "completed" | "error";
    progress: number;
  } | null>(null);
  const dropPcRef = useRef<RTCPeerConnection | null>(null);
  const dropCleanupRef = useRef<(() => void) | null>(null);

  useEffect(() => {
    setCanReturn(typeof window !== "undefined" && window.history.length > 1);
    setMuted(isDropMuted());
    const dev = getOrCreateLocalDevice();
    setLocalDevice(dev);

    if (typeof window !== "undefined") {
      const params = new URLSearchParams(window.location.search);
      const pairParam = params.get("pair");
      const roomParam = params.get("room");
      const shareTextParam = params.get("shareText");
      if (pairParam) {
        setInitialPairCode(pairParam);
        setActiveDrawer("devices");
      } else if (roomParam) {
        setInitialRoomCode(roomParam);
        setActiveDrawer("rooms");
      } else if (shareTextParam) {
        setMode("send");
        setSendKind("text");
        setTextPayload(shareTextParam);
      }
    }

    return () => {
      wakeLockRef.current?.release().catch(() => {});
      dropCleanupRef.current?.();
      dropPcRef.current?.close();
    };
  }, []);

  // Screen Wake Lock during active Drop streaming
  useEffect(() => {
    if (dropSession?.status === "streaming") {
      acquireWakeLock().then((wl) => {
        wakeLockRef.current = wl;
      });
    } else if (wakeLockRef.current) {
      wakeLockRef.current.release().catch(() => {});
      wakeLockRef.current = null;
    }
  }, [dropSession?.status]);

  // Device online heartbeat & incoming drop listener
  useEffect(() => {
    if (!localDevice.deviceId) return;
    const devRef = doc(db, "padSettings", `drop_device_${localDevice.deviceId}`);
    const beat = () => {
      setDoc(
        devRef,
        {
          deviceId: localDevice.deviceId,
          deviceName: localDevice.deviceName,
          lastSeen: new Date().toISOString(),
        },
        { merge: true }
      ).catch(() => {});
    };
    beat();
    const interval = setInterval(beat, 15000);

    const unsub = onSnapshot(devRef, (snap) => {
      const data = snap.data();
      if (data?.incomingDrop?.code) {
        setIncomingDrop(data.incomingDrop);
        playDropChime("incoming");
        notifyDropEvent(
          `Incoming Drop from ${data.incomingDrop.fromName}`,
          data.incomingDrop.fileName
        );
      } else {
        setIncomingDrop(null);
      }
    });

    return () => {
      clearInterval(interval);
      unsub();
    };
  }, [localDevice.deviceId, localDevice.deviceName]);

  const stopDrop = async () => {
    pausedRef.current = false;
    setIsPaused(false);
    setNetDiag(null);
    setLiveMediaKind(null);
    if (liveStreamRef.current) {
      liveStreamRef.current.getTracks().forEach((t) => t.stop());
      liveStreamRef.current = null;
    }
    resumeResolverRef.current?.();
    resumeResolverRef.current = null;
    channelRef.current = null;
    dropCleanupRef.current?.();
    dropCleanupRef.current = null;
    if (dropPcRef.current) {
      dropPcRef.current.close();
      dropPcRef.current = null;
    }
    if (dropSession?.id) {
      deleteDoc(doc(db, "files", `beam_${dropSession.id}`)).catch(() => {});
    }
    setDropSession(null);
  };

  const togglePause = () => {
    const next = !pausedRef.current;
    pausedRef.current = next;
    setIsPaused(next);
    if (channelRef.current?.readyState === "open") {
      channelRef.current.send(JSON.stringify({ __CTRL__: next ? "PAUSE" : "RESUME" }));
    }
    if (!next) {
      resumeResolverRef.current?.();
      resumeResolverRef.current = null;
    }
  };

  useEffect(() => {
    if (liveMediaKind && livePreviewRef.current && liveStreamRef.current) {
      livePreviewRef.current.srcObject = liveStreamRef.current;
      livePreviewRef.current.play().catch(() => {});
    }
  }, [liveMediaKind, dropSession]);

  const startLiveMediaDrop = async (kind: "screen" | "camera") => {
    try {
      let stream: MediaStream;
      if (kind === "screen") {
        try {
          stream = await navigator.mediaDevices.getDisplayMedia({ video: true, audio: true });
        } catch {
          stream = await navigator.mediaDevices.getDisplayMedia({ video: true, audio: false });
        }
      } else {
        try {
          stream = await navigator.mediaDevices.getUserMedia({ video: true, audio: true });
        } catch {
          try {
            stream = await navigator.mediaDevices.getUserMedia({ video: true, audio: false });
          } catch {
            stream = await navigator.mediaDevices.getUserMedia({ video: false, audio: true });
          }
        }
      }

      await stopDrop();
      liveStreamRef.current = stream;
      setLiveMediaKind(kind);

      const chars = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
      let dropId = "";
      for (let i = 0; i < 6; i++) dropId += chars[Math.floor(Math.random() * chars.length)];
      const dropUrl = `${window.location.origin}/drop/${dropId}`;
      const label = kind === "screen" ? "Live Screen Share" : "Live Camera Stream";
      const virtualFile = new File([], label, { type: "media/padx-live" });
      setDropSession({ id: dropId, file: virtualFile, url: dropUrl, status: "waiting", progress: 100 });

      const pc = new RTCPeerConnection(DROP_ICE_SERVERS);
      dropPcRef.current = pc;
      stream.getTracks().forEach((track) => {
        pc.addTrack(track, stream);
        track.onended = () => {
          stopDrop();
        };
      });

      const diagInterval = setInterval(async () => {
        if (pc.connectionState === "connected") {
          setDropSession((prev) => (prev ? { ...prev, status: "streaming" } : null));
          setNetDiag(await getWebRtcDiagnostics(pc));
        }
      }, 1500);

      const dropDocId = `beam_${dropId}`;
      pc.onicecandidate = (e) => {
        if (e.candidate) {
          addDoc(collection(db, "files", dropDocId, "senderCandidates"), e.candidate.toJSON()).catch(() => {});
        }
      };

      const offer = await pc.createOffer();
      await pc.setLocalDescription(offer);

      const pinHash = dropPin.trim() ? await hashPasscode(dropPin.trim()) : null;
      const dropRef = doc(db, "files", dropDocId);
      await setDoc(dropRef, {
        padId: "__beam__",
        fileName: label,
        fileSize: 0,
        fileType: "media/padx-live",
        offer: { type: offer.type, sdp: offer.sdp },
        pinHash,
        createdAt: new Date().toISOString(),
      });

      let answerApplied = false;
      const unsubRoom = onSnapshot(dropRef, (snap) => {
        const d = snap.data();
        if (d?.answer && !answerApplied) {
          answerApplied = true;
          pc.setRemoteDescription(new RTCSessionDescription(d.answer)).catch(() => {});
          setDropSession((prev) => (prev ? { ...prev, status: "streaming" } : null));
        }
      });

      const unsubCand = onSnapshot(collection(db, "files", dropDocId, "receiverCandidates"), (snap) => {
        snap.docChanges().forEach((change) => {
          if (change.type === "added") {
            pc.addIceCandidate(new RTCIceCandidate(change.doc.data())).catch(() => {});
          }
        });
      });

      dropCleanupRef.current = () => {
        clearInterval(diagInterval);
        unsubRoom();
        unsubCand();
      };

      toast(`${label} code "${dropId}" ready!`, "info");
    } catch {
      toast("Permission denied or media unavailable.", "error");
    }
  };

  const startSendDrop = async (
    entries: { file: File; relativePath: string }[],
    targetDevice?: { id: string; name: string }
  ) => {
    if (entries.length === 0) return;
    let fileToSend: File;
    if (entries.length > 1 || entries[0].relativePath.includes("/")) {
      toast(`Packaging ${entries.length} item(s) for P2P Drop...`, "info");
      fileToSend = await packageDropBatch(entries);
    } else {
      fileToSend = entries[0].file;
    }

    await stopDrop();
    const chars = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
    let dropId = "";
    for (let i = 0; i < 6; i++) dropId += chars[Math.floor(Math.random() * chars.length)];
    const dropUrl = `${window.location.origin}/drop/${dropId}`;
    setDropSession({ id: dropId, file: fileToSend, url: dropUrl, status: "waiting", progress: 0 });

    const sha256Promise = computeSha256Hex(fileToSend);

    try {
      const pc = new RTCPeerConnection(DROP_ICE_SERVERS);
      dropPcRef.current = pc;

      const channel = pc.createDataChannel("file-beam");
      channel.binaryType = "arraybuffer";
      channel.bufferedAmountLowThreshold = 4 * 1024 * 1024;
      channelRef.current = channel;

      const diagInterval = setInterval(async () => {
        if (pc.connectionState === "connected") {
          setNetDiag(await getWebRtcDiagnostics(pc));
        }
      }, 2000);

      channel.onopen = async () => {
        setDropSession((prev) => (prev ? { ...prev, status: "streaming", progress: 0 } : null));
        setNetDiag(await getWebRtcDiagnostics(pc));
        const SLAB_SIZE = 4 * 1024 * 1024;
        const FRAME_SIZE = 128 * 1024;
        const HIGH_WATER = 8 * 1024 * 1024;
        let offset = 0;
        let lastUiTick = Date.now();

        while (offset < fileToSend.size) {
          if (channel.readyState !== "open") break;
          if (pausedRef.current) {
            await new Promise<void>((resolve) => {
              resumeResolverRef.current = resolve;
            });
            if (channel.readyState !== "open") break;
          }
          const slabEnd = Math.min(offset + SLAB_SIZE, fileToSend.size);
          const slabBytes = new Uint8Array(await fileToSend.slice(offset, slabEnd).arrayBuffer());

          for (let pos = 0; pos < slabBytes.byteLength; pos += FRAME_SIZE) {
            if (channel.readyState !== "open") break;
            if (pausedRef.current) {
              await new Promise<void>((resolve) => {
                resumeResolverRef.current = resolve;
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
              const pct = Math.min(100, Math.round((offset / fileToSend.size) * 100));
              setDropSession((prev) => (prev ? { ...prev, progress: pct } : null));
              lastUiTick = now;
            }
          }
        }

        clearInterval(diagInterval);
        if (channel.readyState === "open") {
          const sha256 = await sha256Promise;
          channel.send(JSON.stringify({ __EOF__: true, sha256 }));
          setDropSession((prev) => (prev ? { ...prev, status: "completed", progress: 100 } : null));
          addDropHistory({
            direction: "sent",
            fileName: fileToSend.name,
            fileSize: fileToSend.size,
            fileType: fileToSend.type || "application/octet-stream",
            code: dropId,
            verified: Boolean(sha256),
          });
          playDropChime("complete");
          notifyDropEvent("PadX Drop Complete", `"${fileToSend.name}" sent successfully!`);
          toast(`P2P Drop "${fileToSend.name}" complete!`, "success");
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

      const pinHash = dropPin.trim() ? await hashPasscode(dropPin.trim()) : null;
      const dropRef = doc(db, "files", dropDocId);
      await setDoc(dropRef, {
        padId: "__beam__",
        fileName: fileToSend.name,
        fileSize: fileToSend.size,
        fileType: fileToSend.type || "application/octet-stream",
        offer: { type: offer.type, sdp: offer.sdp },
        pinHash,
        createdAt: new Date().toISOString(),
      });

      let answerApplied = false;
      const unsubRoom = onSnapshot(dropRef, (snap) => {
        const d = snap.data();
        if (d?.answer && !answerApplied) {
          answerApplied = true;
          pc.setRemoteDescription(new RTCSessionDescription(d.answer)).catch(() => {});
        }
      });

      const unsubCand = onSnapshot(collection(db, "files", dropDocId, "receiverCandidates"), (snap) => {
        snap.docChanges().forEach((change) => {
          if (change.type === "added") {
            pc.addIceCandidate(new RTCIceCandidate(change.doc.data())).catch(() => {});
          }
        });
      });

      dropCleanupRef.current = () => {
        clearInterval(diagInterval);
        unsubRoom();
        unsubCand();
      };
      if (targetDevice) {
        await setDoc(
          doc(db, "padSettings", `drop_device_${targetDevice.id}`),
          {
            incomingDrop: {
              code: dropId,
              fromName: localDevice.deviceName,
              fileName: fileToSend.name,
            },
          },
          { merge: true }
        ).catch(() => {});
        toast(`Drop invite sent to "${targetDevice.name}"!`, "success");
      } else {
        toast(`Drop code "${dropId}" ready! Keep this tab open.`, "info");
      }
    } catch {
      setDropSession((prev) => (prev ? { ...prev, status: "error" } : null));
    }
  };

  const handleJoin = (e: React.FormEvent) => {
    e.preventDefault();
    const cleaned = code.trim().toUpperCase();
    if (!cleaned) return;
    router.push(`/drop/${cleaned}`);
  };

  const handlePasteCode = async () => {
    try {
      const text = await navigator.clipboard.readText();
      const cleaned = text.trim().toUpperCase().replace(/[^A-Z0-9]/g, "").slice(0, 12);
      if (cleaned) setCode(cleaned);
    } catch {}
  };

  return (
    <div className="min-h-screen bg-background text-foreground flex flex-col items-center py-6 px-4 sm:px-6 font-sans relative overflow-y-auto">
      <div className={`w-full max-w-md sm:max-w-lg flex items-center ${canReturn ? "justify-between" : "justify-end"} mb-4 pt-2 z-10`}>
        {canReturn && (
          <button
            onClick={() => router.back()}
            className="flex items-center gap-1.5 px-3.5 py-2 rounded-full glass-clear hover:glass-frosted border border-slate-300 dark:border-white/15 text-xs font-semibold transition-all"
            title="Return"
          >
            <ChevronLeft size={16} />
            <span>Return</span>
          </button>
        )}
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => {
              const next = !muted;
              setMuted(next);
              setDropMuted(next);
              if (!next) {
                requestDropNotificationPermission();
                playDropChime("incoming");
              }
            }}
            className="p-2 rounded-full glass-clear hover:glass-frosted border border-slate-300 dark:border-white/15 transition-all"
            title={muted ? "Unmute Drop Alerts" : "Mute Drop Alerts"}
          >
            {muted ? <BellOff size={16} className="text-slate-400" /> : <Bell size={16} />}
          </button>
          <ThemeToggle />
        </div>
      </div>

      <div className="w-full max-w-md sm:max-w-lg flex flex-col items-center gap-4 relative z-10 my-auto">
        {incomingDrop && (
          <div className="w-full glass-frosted border border-emerald-500/40 rounded-2xl p-3.5 flex items-center justify-between gap-3 shadow-xl animate-in fade-in slide-in-from-top-2">
            <div className="min-w-0">
              <p className="text-xs font-extrabold truncate">
                {incomingDrop.fromName} → {incomingDrop.fileName}
              </p>
              <p className="text-[10px] font-mono text-emerald-500">Incoming P2P Drop</p>
            </div>
            <div className="flex items-center gap-1.5 shrink-0">
              <button
                type="button"
                onClick={async () => {
                  const dropCode = incomingDrop.code;
                  setIncomingDrop(null);
                  if (localDevice.deviceId) {
                    await setDoc(
                      doc(db, "padSettings", `drop_device_${localDevice.deviceId}`),
                      { incomingDrop: null },
                      { merge: true }
                    ).catch(() => {});
                  }
                  router.push(`/drop/${dropCode}`);
                }}
                className="px-3 py-1.5 rounded-xl bg-emerald-500 text-white text-xs font-bold"
              >
                Accept
              </button>
              <button
                type="button"
                onClick={async () => {
                  setIncomingDrop(null);
                  if (localDevice.deviceId) {
                    await setDoc(
                      doc(db, "padSettings", `drop_device_${localDevice.deviceId}`),
                      { incomingDrop: null },
                      { merge: true }
                    ).catch(() => {});
                  }
                }}
                className="p-1.5 rounded-xl glass-clear text-slate-400 hover:text-foreground"
              >
                <X size={14} />
              </button>
            </div>
          </div>
        )}

        {dropSession ? (
          <div className="w-full flex flex-col items-center gap-3">
            {/* Row 1: Drop Code + Pause/Resume + Close */}
            <div className="w-full flex items-center gap-2">
              <div className="flex-1 flex items-center justify-between gap-2 glass-frosted border border-slate-300/80 dark:border-white/20 rounded-2xl px-3.5 py-2">
                <div className="flex items-center gap-2 min-w-0">
                  <Radio size={14} className={dropSession.status === "streaming" && !isPaused ? "animate-pulse text-emerald-500 shrink-0" : "shrink-0"} />
                  <span className="text-[10px] uppercase tracking-wider font-bold text-slate-500 dark:text-gray-400 shrink-0">CODE</span>
                  <span className="text-base sm:text-lg font-mono font-black tracking-[0.22em] truncate">
                    {dropSession.id}
                  </span>
                </div>
                <button
                  onClick={() => {
                    navigator.clipboard.writeText(dropSession.id);
                    toast(`Copied code "${dropSession.id}"!`, "success");
                  }}
                  className="p-1.5 rounded-xl bg-slate-900 text-white dark:bg-white dark:text-black shrink-0 flex items-center justify-center shadow-md active:scale-95"
                  title="Copy Drop Code"
                >
                  <Copy size={14} />
                </button>
              </div>
              {dropSession.status === "streaming" && (
                <button
                  onClick={togglePause}
                  className="p-2.5 rounded-full glass-frosted border border-slate-300/80 dark:border-white/20 shrink-0"
                  title={isPaused ? "Resume Transfer" : "Pause Transfer"}
                >
                  {isPaused ? <Play size={16} /> : <Pause size={16} />}
                </button>
              )}
              <button
                onClick={stopDrop}
                className="p-2.5 rounded-full glass-frosted border border-slate-300/80 dark:border-white/20 shrink-0"
                title="Cancel Drop"
              >
                <X size={18} />
              </button>
            </div>

            {/* Row 2: Drop URL */}
            <div className="w-full relative">
              <input
                readOnly
                value={dropSession.url}
                className="w-full glass-frosted border border-slate-300/80 dark:border-white/20 rounded-2xl py-2.5 px-4 text-xs font-mono outline-none pr-12"
              />
              <button
                onClick={() => {
                  navigator.clipboard.writeText(dropSession.url);
                  toast("Drop link copied!", "success");
                }}
                className="absolute right-1.5 top-1/2 -translate-y-1/2 p-1.5 rounded-xl bg-slate-900 text-white dark:bg-white dark:text-black flex items-center justify-center shadow-md"
                title="Copy Drop URL"
              >
                <Copy size={14} />
              </button>
            </div>

            {liveMediaKind && (
              <div className="w-full rounded-2xl overflow-hidden border border-white/20 bg-black relative">
                <video ref={livePreviewRef} muted playsInline autoPlay className="w-full max-h-44 object-contain" />
                <span className="absolute top-2 left-2 px-2 py-0.5 rounded-full bg-red-500 text-white text-[10px] font-bold uppercase tracking-wider animate-pulse">
                  Live {liveMediaKind}
                </span>
              </div>
            )}

            <ThermalReceipt
              title="*** PADX DROP ***"
              subtitle={dropSession.file.name}
              meta={`${formatSize(dropSession.file.size)} • CODE: ${dropSession.id}${
                netDiag ? ` • ${netDiag.connectionType}${netDiag.rttMs !== null ? ` (${netDiag.rttMs}ms)` : ""}` : ""
              }`}
              statusLabel={dropPin.trim() ? "SECURITY:" : undefined}
              statusValue={dropPin.trim() ? "PIN LOCKED" : undefined}
              qrValue={dropSession.url}
              qrSize={220}
              scanInstruction="POINT CAMERA TO RECEIVE"
              showLoaderOverlay={dropSession.status === "streaming" && dropSession.progress < 100 && !liveMediaKind}
              progress={{
                percent: dropSession.progress,
                label:
                  dropSession.status === "waiting"
                    ? "Waiting for receiver to open link or scan QR..."
                    : isPaused
                      ? `Paused at ${dropSession.progress}%`
                      : dropSession.status === "streaming"
                        ? `Streaming direct: ${dropSession.progress}%`
                        : dropSession.status === "completed"
                          ? "Transfer complete!"
                          : "P2P connection error.",
              }}
            />
          </div>
        ) : (
          <div className="w-full glass-frosted border border-slate-300/80 dark:border-white/20 rounded-3xl p-6 sm:p-8 shadow-2xl flex flex-col items-center text-center gap-5">
            {/* PadX Logo + DROP */}
            <div className="flex flex-col items-center gap-2">
              <PadXLogo size="lg" />
              <h1 className="text-sm sm:text-base font-black uppercase tracking-[0.38em] text-slate-700 dark:text-white/85">
                DROP
              </h1>
            </div>

            {/* Send / Receive Switcher */}
            <div className="w-full flex rounded-2xl glass-clear p-1 border border-slate-300/70 dark:border-white/15">
              <button
                type="button"
                onClick={() => setMode("send")}
                className={`flex-1 py-2 px-3 rounded-xl text-xs font-bold flex items-center justify-center gap-1.5 transition-all ${
                  mode === "send"
                    ? "bg-slate-900 text-white dark:bg-white dark:text-black shadow-md"
                    : "text-slate-600 dark:text-gray-300 hover:text-foreground"
                }`}
              >
                <UploadCloud size={14} /> Send
              </button>
              <button
                type="button"
                onClick={() => setMode("receive")}
                className={`flex-1 py-2 px-3 rounded-xl text-xs font-bold flex items-center justify-center gap-1.5 transition-all ${
                  mode === "receive"
                    ? "bg-slate-900 text-white dark:bg-white dark:text-black shadow-md"
                    : "text-slate-600 dark:text-gray-300 hover:text-foreground"
                }`}
              >
                <Radio size={14} /> Receive
              </button>
            </div>

            {mode === "receive" ? (
              <form onSubmit={handleJoin} className="w-full flex flex-col gap-3.5">
                <div className="w-full relative">
                  <input
                    type="text"
                    value={code}
                    onChange={(e) => setCode(e.target.value.toUpperCase())}
                    placeholder="K9M2X4"
                    maxLength={12}
                    autoFocus
                    className="w-full px-4 py-3.5 pr-24 rounded-2xl glass-clear border border-slate-300 dark:border-white/20 focus:border-slate-500 dark:focus:border-white/50 outline-none text-center font-mono text-2xl font-black tracking-[0.28em] uppercase"
                  />
                  <div className="absolute right-2 top-1/2 -translate-y-1/2 flex items-center gap-1">
                    <button
                      type="button"
                      onClick={() => setShowQrScanner(true)}
                      className="p-2 rounded-xl glass-clear hover:glass-frosted border border-slate-300/70 dark:border-white/15 text-slate-600 dark:text-gray-300"
                      title="Scan QR Code"
                    >
                      <QrCode size={15} />
                    </button>
                    <button
                      type="button"
                      onClick={handlePasteCode}
                      className="p-2 rounded-xl glass-clear hover:glass-frosted border border-slate-300/70 dark:border-white/15 text-slate-600 dark:text-gray-300"
                      title="Paste Code"
                    >
                      <Clipboard size={15} />
                    </button>
                  </div>
                </div>

                <button
                  type="submit"
                  disabled={!code.trim()}
                  className="w-full py-3.5 rounded-2xl bg-slate-900 text-white dark:bg-white dark:text-black font-bold text-xs uppercase tracking-wider flex items-center justify-center gap-2 hover:opacity-90 disabled:opacity-40 transition-all shadow-lg"
                >
                  <span>Connect</span>
                  <ArrowRight size={14} />
                </button>
              </form>
            ) : (
              <div className="w-full flex flex-col gap-3.5">
                {/* File / Text / Live Media Mode Pill */}
                <div className="flex items-center justify-center gap-1.5 flex-wrap">
                  <button
                    type="button"
                    onClick={() => setSendKind("file")}
                    className={`px-3 py-1 rounded-xl text-[11px] font-bold flex items-center gap-1 transition-all ${
                      sendKind === "file"
                        ? "bg-slate-900 text-white dark:bg-white dark:text-black"
                        : "glass-clear text-slate-500 dark:text-gray-400"
                    }`}
                  >
                    <UploadCloud size={12} /> File / Folder
                  </button>
                  <button
                    type="button"
                    onClick={() => setSendKind("text")}
                    className={`px-3 py-1 rounded-xl text-[11px] font-bold flex items-center gap-1 transition-all ${
                      sendKind === "text"
                        ? "bg-slate-900 text-white dark:bg-white dark:text-black"
                        : "glass-clear text-slate-500 dark:text-gray-400"
                    }`}
                  >
                    <FileText size={12} /> Text / Link
                  </button>
                  <button
                    type="button"
                    onClick={() => setSendKind("media")}
                    className={`px-3 py-1 rounded-xl text-[11px] font-bold flex items-center gap-1 transition-all ${
                      sendKind === "media"
                        ? "bg-slate-900 text-white dark:bg-white dark:text-black"
                        : "glass-clear text-slate-500 dark:text-gray-400"
                    }`}
                  >
                    <Monitor size={12} /> Live Media
                  </button>
                </div>

                {sendKind === "media" ? (
                  <div className="w-full flex flex-col gap-3">
                    <div className="grid grid-cols-2 gap-2.5">
                      <button
                        type="button"
                        onClick={() => startLiveMediaDrop("screen")}
                        className="py-6 px-3 rounded-2xl glass-clear hover:glass-frosted border border-slate-300 dark:border-white/20 flex flex-col items-center gap-2 transition-all"
                      >
                        <Monitor size={24} />
                        <span className="text-xs font-bold">Share Screen</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => startLiveMediaDrop("camera")}
                        className="py-6 px-3 rounded-2xl glass-clear hover:glass-frosted border border-slate-300 dark:border-white/20 flex flex-col items-center gap-2 transition-all"
                      >
                        <Video size={24} />
                        <span className="text-xs font-bold">Camera &amp; Audio</span>
                      </button>
                    </div>
                    <div className="relative w-full">
                      <Lock size={13} className="absolute left-3.5 top-1/2 -translate-y-1/2 text-slate-400" />
                      <input
                        type="password"
                        inputMode="numeric"
                        maxLength={8}
                        value={dropPin}
                        onChange={(e) => setDropPin(e.target.value)}
                        placeholder="PIN (Optional)"
                        className="w-full pl-9 pr-4 py-2.5 rounded-2xl glass-clear border border-slate-300 dark:border-white/20 outline-none text-xs font-mono"
                      />
                    </div>
                  </div>
                ) : sendKind === "text" ? (
                  <div className="w-full flex flex-col gap-2.5">
                    <textarea
                      value={textPayload}
                      onChange={(e) => setTextPayload(e.target.value)}
                      placeholder="Paste text, link, or code snippet..."
                      rows={4}
                      className="w-full p-3.5 rounded-2xl glass-clear border border-slate-300 dark:border-white/20 text-xs font-mono outline-none resize-none"
                    />
                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        onClick={async () => {
                          try {
                            const clip = await navigator.clipboard.readText();
                            if (clip) setTextPayload(clip);
                          } catch {}
                        }}
                        className="px-3.5 py-2.5 rounded-2xl glass-clear border border-slate-300 dark:border-white/20 text-xs font-bold flex items-center gap-1.5"
                      >
                        <Clipboard size={13} /> Paste
                      </button>
                      <button
                        type="button"
                        disabled={!textPayload.trim()}
                        onClick={() => {
                          const f = new File([textPayload], "padx-note.txt", {
                            type: "text/padx-drop",
                          });
                          startSendDrop([{ file: f, relativePath: f.name }]);
                        }}
                        className="flex-1 py-2.5 rounded-2xl bg-slate-900 text-white dark:bg-white dark:text-black font-bold text-xs uppercase tracking-wider disabled:opacity-40"
                      >
                        Send Text
                      </button>
                    </div>
                  </div>
                ) : (
                  <>
                    <input
                      ref={fileInputRef}
                      type="file"
                      multiple
                      className="hidden"
                      onChange={(e) => {
                        const list = e.target.files ? Array.from(e.target.files) : [];
                        if (list.length > 0) {
                          startSendDrop(list.map((file) => ({ file, relativePath: file.name })));
                        }
                        e.target.value = "";
                      }}
                    />
                    <input
                      ref={folderInputRef}
                      type="file"
                      multiple
                      {...({ webkitdirectory: "", directory: "" } as any)}
                      className="hidden"
                      onChange={(e) => {
                        const list = e.target.files ? Array.from(e.target.files) : [];
                        if (list.length > 0) {
                          startSendDrop(
                            list.map((file) => ({
                              file,
                              relativePath: (file as any).webkitRelativePath || file.name,
                            }))
                          );
                        }
                        e.target.value = "";
                      }}
                    />

                    <button
                      type="button"
                      onClick={() => fileInputRef.current?.click()}
                      onDragOver={(e) => e.preventDefault()}
                      onDrop={async (e) => {
                        e.preventDefault();
                        const entries = await collectDroppedEntries(e.dataTransfer);
                        if (entries.length > 0) startSendDrop(entries);
                      }}
                      className="w-full py-9 px-4 rounded-2xl border-2 border-dashed border-slate-300 dark:border-white/25 glass-clear hover:glass-frosted transition-all flex flex-col items-center gap-2.5 cursor-pointer"
                    >
                      <UploadCloud size={28} className="text-slate-700 dark:text-gray-200" />
                      <span className="text-xs font-black uppercase tracking-widest">DROP FILES</span>
                    </button>

                    <div className="w-full flex items-center gap-2">
                      <button
                        type="button"
                        onClick={() => folderInputRef.current?.click()}
                        className="px-3.5 py-2.5 rounded-2xl glass-clear hover:glass-frosted border border-slate-300 dark:border-white/20 text-xs font-bold flex items-center gap-1.5 shrink-0"
                        title="Send entire folder preserving subfolder structure"
                      >
                        <FolderUp size={14} /> Folder
                      </button>
                      <div className="relative flex-1">
                        <Lock size={13} className="absolute left-3.5 top-1/2 -translate-y-1/2 text-slate-400" />
                        <input
                          type="password"
                          inputMode="numeric"
                          maxLength={8}
                          value={dropPin}
                          onChange={(e) => setDropPin(e.target.value)}
                          placeholder="PIN (Optional)"
                          className="w-full pl-9 pr-4 py-2.5 rounded-2xl glass-clear border border-slate-300 dark:border-white/20 outline-none text-xs font-mono"
                        />
                      </div>
                    </div>
                  </>
                )}
              </div>
            )}
          </div>
        )}
      </div>

      {/* Bottom-Right Stacked Options: Devices, Rooms, History */}
      {!dropSession && (
        <div className="fixed bottom-5 right-4 z-30 flex flex-col items-end gap-2">
          <button
            type="button"
            onClick={() => setActiveDrawer(activeDrawer === "devices" ? null : "devices")}
            className="px-3.5 py-2 rounded-2xl glass-frosted border border-slate-300/80 dark:border-white/20 text-xs font-bold flex items-center gap-2 shadow-lg hover:scale-[1.02] transition-all"
          >
            <Laptop size={14} /> <span>Devices</span>
          </button>
          <button
            type="button"
            onClick={() => setActiveDrawer(activeDrawer === "rooms" ? null : "rooms")}
            className="px-3.5 py-2 rounded-2xl glass-frosted border border-slate-300/80 dark:border-white/20 text-xs font-bold flex items-center gap-2 shadow-lg hover:scale-[1.02] transition-all"
          >
            <Users size={14} /> <span>Rooms</span>
          </button>
          <button
            type="button"
            onClick={() => setActiveDrawer(activeDrawer === "history" ? null : "history")}
            className="px-3.5 py-2 rounded-2xl glass-frosted border border-slate-300/80 dark:border-white/20 text-xs font-bold flex items-center gap-2 shadow-lg hover:scale-[1.02] transition-all"
          >
            <History size={14} /> <span>History</span>
          </button>
        </div>
      )}

      {/* Drawer Modal for Devices / Rooms / History */}
      {activeDrawer && (
        <div
          onClick={() => setActiveDrawer(null)}
          className="fixed inset-0 z-40 bg-black/60 backdrop-blur-md flex items-center justify-center p-4 animate-in fade-in duration-150"
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-md glass-frosted border border-slate-300/80 dark:border-white/20 rounded-3xl p-5 shadow-2xl flex flex-col gap-4"
          >
            <div className="flex items-center justify-between">
              <span className="text-xs font-black uppercase tracking-widest flex items-center gap-2">
                {activeDrawer === "devices" && <><Laptop size={14} /> Paired Devices</>}
                {activeDrawer === "rooms" && <><Users size={14} /> Drop Rooms</>}
                {activeDrawer === "history" && <><History size={14} /> Transfer History</>}
              </span>
              <button
                type="button"
                onClick={() => setActiveDrawer(null)}
                className="p-1.5 rounded-full glass-clear border border-white/15"
              >
                <X size={15} />
              </button>
            </div>
            {activeDrawer === "history" ? (
              <DropHistoryPanel />
            ) : (
              <DropNetworkPanel
                mode={activeDrawer}
                localDevice={localDevice}
                onDeviceNameChange={(name) =>
                  setLocalDevice((prev) => ({ ...prev, deviceName: name }))
                }
                onSendToDevice={(id, name, file) => {
                  setActiveDrawer(null);
                  startSendDrop([{ file, relativePath: file.name }], { id, name });
                }}
                initialPairCode={initialPairCode}
                initialRoomCode={initialRoomCode}
                onOpenScanner={() => setShowQrScanner(true)}
              />
            )}
          </div>
        </div>
      )}

      <QrScannerModal
        isOpen={showQrScanner}
        onClose={() => setShowQrScanner(false)}
        onScan={(decoded) => {
          setShowQrScanner(false);
          const pairMatch = decoded.match(/[?&]pair=([A-Za-z0-9]+)/);
          if (pairMatch) {
            setInitialPairCode(pairMatch[1].toUpperCase());
            setActiveDrawer("devices");
            return;
          }
          const roomMatch = decoded.match(/[?&]room=([A-Za-z0-9]+)/);
          if (roomMatch) {
            setInitialRoomCode(roomMatch[1].toUpperCase());
            setActiveDrawer("rooms");
            return;
          }
          const match = decoded.match(/\/(?:drop|beam)\/([A-Za-z0-9]+)/);
          const extracted = (match ? match[1] : decoded.trim()).toUpperCase();
          if (extracted) router.push(`/drop/${extracted}`);
        }}
      />
    </div>
  );
}
