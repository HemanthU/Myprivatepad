"use client";

import { useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { doc, setDoc, onSnapshot, collection, addDoc, deleteDoc } from "firebase/firestore";
import { db } from "@/lib/firebase";
import ThemeToggle from "@/components/ThemeToggle";
import ThermalReceipt from "@/components/ui/ThermalReceipt";
import QrScannerModal from "@/components/ui/QrScannerModal";
import { formatSize, hashPasscode } from "@/lib/fileUtils";
import { useToast } from "@/hooks/useToast";
import JSZip from "jszip";
import {
  Radio,
  ArrowRight,
  ChevronLeft,
  ShieldCheck,
  Clipboard,
  Zap,
  UploadCloud,
  Copy,
  X,
  Lock,
  QrCode,
} from "lucide-react";

const ICE_SERVERS: RTCConfiguration = {
  iceServers: [
    { urls: "stun:stun.l.google.com:19302" },
    { urls: "stun:stun1.l.google.com:19302" },
  ],
};

export default function BeamHubPage() {
  const router = useRouter();
  const { toast } = useToast();
  const [mode, setMode] = useState<"receive" | "send">("receive");
  const [code, setCode] = useState("");
  const [beamPin, setBeamPin] = useState("");
  const [showQrScanner, setShowQrScanner] = useState(false);
  const fileInputRef = useRef<HTMLInputElement>(null);

  // Sender WebRTC P2P Beam state
  const [beamSession, setBeamSession] = useState<{
    id: string;
    file: File;
    url: string;
    status: "waiting" | "streaming" | "completed" | "error";
    progress: number;
  } | null>(null);
  const beamPcRef = useRef<RTCPeerConnection | null>(null);
  const beamCleanupRef = useRef<(() => void) | null>(null);

  const stopBeam = async () => {
    beamCleanupRef.current?.();
    beamCleanupRef.current = null;
    if (beamPcRef.current) {
      beamPcRef.current.close();
      beamPcRef.current = null;
    }
    if (beamSession?.id) {
      deleteDoc(doc(db, "files", `beam_${beamSession.id}`)).catch(() => {});
    }
    setBeamSession(null);
  };

  useEffect(() => {
    return () => {
      beamCleanupRef.current?.();
      beamPcRef.current?.close();
    };
  }, []);

  const startSendBeam = async (rawFiles: File[]) => {
    if (rawFiles.length === 0) return;
    let fileToSend = rawFiles[0];
    if (rawFiles.length > 1) {
      toast(`Packaging ${rawFiles.length} files for P2P Beam...`, "info");
      const zip = new JSZip();
      rawFiles.forEach((f) => zip.file(f.name, f));
      const blob = await zip.generateAsync({ type: "blob", compression: "STORE" });
      fileToSend = new File([blob], `padx-beam-${rawFiles.length}-files.zip`, {
        type: "application/zip",
      });
    }

    await stopBeam();
    const chars = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
    let beamId = "";
    for (let i = 0; i < 6; i++) beamId += chars[Math.floor(Math.random() * chars.length)];
    const beamUrl = `${window.location.origin}/beam/${beamId}`;
    setBeamSession({ id: beamId, file: fileToSend, url: beamUrl, status: "waiting", progress: 0 });

    try {
      const pc = new RTCPeerConnection(ICE_SERVERS);
      beamPcRef.current = pc;

      const channel = pc.createDataChannel("file-beam");
      channel.binaryType = "arraybuffer";
      channel.bufferedAmountLowThreshold = 4 * 1024 * 1024;

      channel.onopen = async () => {
        setBeamSession((prev) => (prev ? { ...prev, status: "streaming", progress: 0 } : null));
        const SLAB_SIZE = 4 * 1024 * 1024;
        const FRAME_SIZE = 128 * 1024;
        const HIGH_WATER = 8 * 1024 * 1024;
        let offset = 0;
        let lastUiTick = Date.now();

        while (offset < fileToSend.size) {
          if (channel.readyState !== "open") break;
          const slabEnd = Math.min(offset + SLAB_SIZE, fileToSend.size);
          const slabBytes = new Uint8Array(await fileToSend.slice(offset, slabEnd).arrayBuffer());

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

            const now = Date.now();
            if (now - lastUiTick >= 150) {
              const pct = Math.min(100, Math.round((offset / fileToSend.size) * 100));
              setBeamSession((prev) => (prev ? { ...prev, progress: pct } : null));
              lastUiTick = now;
            }
          }
        }

        if (channel.readyState === "open") {
          channel.send("__EOF__");
          setBeamSession((prev) => (prev ? { ...prev, status: "completed", progress: 100 } : null));
          toast(`P2P Beam "${fileToSend.name}" complete!`, "success");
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
        fileName: fileToSend.name,
        fileSize: fileToSend.size,
        fileType: fileToSend.type || "application/octet-stream",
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
      navigator.clipboard.writeText(beamId).catch(() => {});
      toast(`Beam code "${beamId}" ready! Keep this tab open.`, "info");
    } catch {
      setBeamSession((prev) => (prev ? { ...prev, status: "error" } : null));
    }
  };

  const handleJoin = (e: React.FormEvent) => {
    e.preventDefault();
    const cleaned = code.trim().toUpperCase();
    if (!cleaned) return;
    router.push(`/beam/${cleaned}`);
  };

  const handlePasteCode = async () => {
    try {
      const text = await navigator.clipboard.readText();
      const cleaned = text.trim().toUpperCase().replace(/[^A-Z0-9]/g, "").slice(0, 12);
      if (cleaned) setCode(cleaned);
    } catch {}
  };

  return (
    <div className="min-h-screen bg-background text-foreground flex flex-col items-center justify-center p-4 sm:p-6 font-sans relative overflow-y-auto">
      <div className="w-full max-w-md sm:max-w-lg flex items-center justify-between mb-4 pt-2 z-10">
        <button
          onClick={() => (window.history.length > 1 ? router.back() : router.push("/"))}
          className="flex items-center gap-1.5 px-3.5 py-2 rounded-full glass-clear hover:glass-frosted border border-slate-300 dark:border-white/15 text-xs font-semibold transition-all"
          title="Return"
        >
          <ChevronLeft size={16} />
          <span>Return</span>
        </button>
        <ThemeToggle />
      </div>

      <div className="w-full max-w-md sm:max-w-lg flex flex-col items-center gap-4 relative z-10 my-auto">
        {beamSession ? (
          <div className="w-full flex flex-col items-center gap-3">
            {/* Row 1: Beam Code + Close */}
            <div className="w-full flex items-center gap-2">
              <div className="flex-1 flex items-center justify-between gap-2 glass-frosted border border-slate-300/80 dark:border-white/20 rounded-2xl px-3.5 py-2">
                <div className="flex items-center gap-2 min-w-0">
                  <Radio size={14} className={beamSession.status === "streaming" ? "animate-pulse text-emerald-500 shrink-0" : "shrink-0"} />
                  <span className="text-[10px] uppercase tracking-wider font-bold text-slate-500 dark:text-gray-400 shrink-0">CODE</span>
                  <span className="text-base sm:text-lg font-mono font-black tracking-[0.22em] truncate">
                    {beamSession.id}
                  </span>
                </div>
                <button
                  onClick={() => {
                    navigator.clipboard.writeText(beamSession.id);
                    toast(`Copied code "${beamSession.id}"!`, "success");
                  }}
                  className="p-1.5 rounded-xl bg-slate-900 text-white dark:bg-white dark:text-black shrink-0 flex items-center justify-center shadow-md active:scale-95"
                  title="Copy Beam Code"
                >
                  <Copy size={14} />
                </button>
              </div>
              <button
                onClick={stopBeam}
                className="p-2.5 rounded-full glass-frosted border border-slate-300/80 dark:border-white/20 shrink-0"
                title="Cancel Beam"
              >
                <X size={18} />
              </button>
            </div>

            {/* Row 2: Beam URL */}
            <div className="w-full relative">
              <input
                readOnly
                value={beamSession.url}
                className="w-full glass-frosted border border-slate-300/80 dark:border-white/20 rounded-2xl py-2.5 px-4 text-xs font-mono outline-none pr-12"
              />
              <button
                onClick={() => {
                  navigator.clipboard.writeText(beamSession.url);
                  toast("Beam link copied!", "success");
                }}
                className="absolute right-1.5 top-1/2 -translate-y-1/2 p-1.5 rounded-xl bg-slate-900 text-white dark:bg-white dark:text-black flex items-center justify-center shadow-md"
                title="Copy Beam URL"
              >
                <Copy size={14} />
              </button>
            </div>

            <ThermalReceipt
              title="*** PADX BEAM ***"
              subtitle={beamSession.file.name}
              meta={`${formatSize(beamSession.file.size)} • CODE: ${beamSession.id}`}
              statusLabel={beamPin.trim() ? "SECURITY:" : undefined}
              statusValue={beamPin.trim() ? "PIN LOCKED" : undefined}
              qrValue={beamSession.url}
              qrSize={220}
              scanInstruction="POINT CAMERA TO RECEIVE"
              progress={{
                percent: beamSession.progress,
                label:
                  beamSession.status === "waiting"
                    ? "Waiting for receiver to open link or scan QR..."
                    : beamSession.status === "streaming"
                      ? `Streaming direct: ${beamSession.progress}%`
                      : beamSession.status === "completed"
                        ? "Transfer complete!"
                        : "P2P connection error.",
              }}
            />
          </div>
        ) : (
          <div className="w-full glass-frosted border border-slate-300/80 dark:border-white/20 rounded-3xl p-6 sm:p-8 shadow-2xl flex flex-col items-center text-center gap-5">
            {/* Upload / Receive Mode Switcher */}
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
                <UploadCloud size={14} /> Send / Upload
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
                <Radio size={14} /> Receive Code
              </button>
            </div>

            <div className="relative">
              <div className="w-16 h-16 rounded-2xl glass-clear border border-slate-300 dark:border-white/20 flex items-center justify-center shadow-inner">
                {mode === "send" ? <UploadCloud size={30} /> : <Radio size={30} />}
              </div>
              <span className="absolute -bottom-1 -right-1 w-6 h-6 rounded-full bg-emerald-500 text-white flex items-center justify-center shadow-md">
                <Zap size={12} />
              </span>
            </div>

            {mode === "receive" ? (
              <form onSubmit={handleJoin} className="w-full flex flex-col gap-4">
                <div className="space-y-1">
                  <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full glass-clear border border-slate-300 dark:border-white/15 text-[10px] font-bold uppercase tracking-wider">
                    <ShieldCheck size={11} className="text-emerald-500" /> PadX AirDrop • WebRTC P2P
                  </span>
                  <h1 className="text-2xl font-extrabold tracking-tight">Receive P2P Beam</h1>
                  <p className="text-xs text-slate-600 dark:text-gray-400">
                    Enter the 6-character Beam code from the sender to stream any file directly.
                  </p>
                </div>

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
                  className="w-full py-3.5 rounded-2xl bg-slate-900 text-white dark:bg-white dark:text-black font-bold text-xs flex items-center justify-center gap-2 hover:opacity-90 disabled:opacity-40 transition-all shadow-lg"
                >
                  <span>Connect &amp; Stream File</span>
                  <ArrowRight size={14} />
                </button>
              </form>
            ) : (
              <div className="w-full flex flex-col gap-4">
                <div className="space-y-1">
                  <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full glass-clear border border-slate-300 dark:border-white/15 text-[10px] font-bold uppercase tracking-wider">
                    <ShieldCheck size={11} className="text-emerald-500" /> Unlimited Size • Zero Cloud
                  </span>
                  <h1 className="text-2xl font-extrabold tracking-tight">Send via P2P Beam</h1>
                  <p className="text-xs text-slate-600 dark:text-gray-400">
                    Pick 1 or multiple files to generate a 6-char Beam code &amp; QR receipt instantly.
                  </p>
                </div>

                <input
                  ref={fileInputRef}
                  type="file"
                  multiple
                  className="hidden"
                  onChange={(e) => {
                    const list = e.target.files ? Array.from(e.target.files) : [];
                    if (list.length > 0) startSendBeam(list);
                    e.target.value = "";
                  }}
                />

                <button
                  type="button"
                  onClick={() => fileInputRef.current?.click()}
                  onDragOver={(e) => e.preventDefault()}
                  onDrop={(e) => {
                    e.preventDefault();
                    const list = e.dataTransfer.files ? Array.from(e.dataTransfer.files) : [];
                    if (list.length > 0) startSendBeam(list);
                  }}
                  className="w-full py-8 px-4 rounded-2xl border-2 border-dashed border-slate-300 dark:border-white/25 glass-clear hover:glass-frosted transition-all flex flex-col items-center gap-2 cursor-pointer"
                >
                  <UploadCloud size={26} className="text-slate-700 dark:text-gray-200" />
                  <span className="text-xs font-bold">Tap to Pick or Drop Files Here</span>
                  <span className="text-[11px] font-mono text-slate-500 dark:text-gray-400">
                    Single file or multi-file batch • Unlimited size
                  </span>
                </button>

                <div className="relative w-full">
                  <Lock size={13} className="absolute left-3.5 top-1/2 -translate-y-1/2 text-slate-400" />
                  <input
                    type="password"
                    inputMode="numeric"
                    maxLength={8}
                    value={beamPin}
                    onChange={(e) => setBeamPin(e.target.value)}
                    placeholder="Optional 4-digit PIN lock"
                    className="w-full pl-9 pr-4 py-2.5 rounded-2xl glass-clear border border-slate-300 dark:border-white/20 outline-none text-xs font-mono"
                  />
                </div>
              </div>
            )}

            <div className="w-full pt-2 border-t border-slate-200/70 dark:border-white/10 flex items-center justify-between text-[11px] font-mono text-slate-500 dark:text-gray-400">
              <span>E2E Encrypted</span>
              <span>•</span>
              <span>No Size Limit</span>
              <span>•</span>
              <span>Direct Transfer</span>
            </div>
          </div>
        )}
      </div>

      <QrScannerModal
        isOpen={showQrScanner}
        onClose={() => setShowQrScanner(false)}
        onScan={(decoded) => {
          setShowQrScanner(false);
          const match = decoded.match(/\/beam\/([A-Za-z0-9]+)/);
          const extracted = (match ? match[1] : decoded.trim()).toUpperCase();
          if (extracted) router.push(`/beam/${extracted}`);
        }}
      />
    </div>
  );
}
