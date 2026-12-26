"use client";

import { useEffect, useRef, useState } from "react";
import { useParams, useRouter } from "next/navigation";
import {
  doc,
  getDoc,
  setDoc,
  onSnapshot,
  collection,
  addDoc,
} from "firebase/firestore";
import { db } from "@/lib/firebase";
import ThemeToggle from "@/components/ThemeToggle";
import ThermalReceipt from "@/components/ui/ThermalReceipt";
import PadXLogo from "@/components/ui/PadXLogo";
import DropPreviewModal from "@/components/ui/DropPreviewModal";
import { addDropHistory } from "@/lib/dropHistory";
import {
  isDropMuted,
  setDropMuted,
  playDropChime,
  notifyDropEvent,
  acquireWakeLock,
} from "@/lib/dropAlerts";
import {
  formatSize,
  formatEta,
  hashPasscode,
  triggerBrowserDownload,
  DROP_ICE_SERVERS,
  computeSha256Hex,
  getWebRtcDiagnostics,
} from "@/lib/fileUtils";
import {
  Radio,
  Download,
  Loader2,
  CheckCircle2,
  AlertTriangle,
  ChevronLeft,
  Lock,
  Eye,
  ShieldCheck,
  Pause,
  Copy,
  Check,
  ExternalLink,
  Bell,
  BellOff,
} from "lucide-react";

export default function P2PDropReceiverPage() {
  const params = useParams();
  const router = useRouter();
  const id = params.id as string;

  const [meta, setMeta] = useState<{
    fileName: string;
    fileSize: number;
    fileType: string;
  } | null>(null);
  const [status, setStatus] = useState<
    "pin" | "connecting" | "receiving" | "paused" | "completed" | "error"
  >("connecting");
  const [pinInput, setPinInput] = useState("");
  const [pinError, setPinError] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [receivedBytes, setReceivedBytes] = useState(0);
  const [speedMBps, setSpeedMBps] = useState(0);
  const [downloadUrl, setDownloadUrl] = useState<string | null>(null);
  const [canReturn, setCanReturn] = useState(false);
  const [integrity, setIntegrity] = useState<"none" | "verified" | "mismatch">("none");
  const [netDiag, setNetDiag] = useState<{ connectionType: string; rttMs: number | null } | null>(null);
  const [showPreview, setShowPreview] = useState(false);
  const [receivedText, setReceivedText] = useState<string | null>(null);
  const [copiedText, setCopiedText] = useState(false);
  const [hasLiveMedia, setHasLiveMedia] = useState(false);
  const [liveMuted, setLiveMuted] = useState(true);
  const [alertMuted, setAlertMuted] = useState(false);
  const wakeLockRef = useRef<WakeLockSentinel | null>(null);
  const liveVideoRef = useRef<HTMLVideoElement>(null);
  const remoteStreamRef = useRef<MediaStream | null>(null);

  useEffect(() => {
    setAlertMuted(isDropMuted());
  }, []);

  useEffect(() => {
    if (status === "receiving") {
      acquireWakeLock().then((wl) => {
        wakeLockRef.current = wl;
      });
    } else if (wakeLockRef.current) {
      wakeLockRef.current.release().catch(() => {});
      wakeLockRef.current = null;
    }
    return () => {
      wakeLockRef.current?.release().catch(() => {});
    };
  }, [status]);

  useEffect(() => {
    if (hasLiveMedia && liveVideoRef.current && remoteStreamRef.current) {
      liveVideoRef.current.srcObject = remoteStreamRef.current;
      liveVideoRef.current.play().catch(() => {});
    }
  }, [hasLiveMedia]);

  const chunksRef = useRef<ArrayBuffer[]>([]);
  const pendingDropDataRef = useRef<{ dropDocId: string; data: any } | null>(null);
  const pcRef = useRef<RTCPeerConnection | null>(null);
  const cleanupRef = useRef<(() => void) | null>(null);
  const startedRef = useRef(false);

  const connectPeer = async (dropDocId: string, data: any) => {
    setStatus("connecting");
    try {
      const dropRef = doc(db, "files", dropDocId);
      const pc = new RTCPeerConnection(DROP_ICE_SERVERS);
      pcRef.current = pc;

      let totalBytes = 0;
      let lastBytes = 0;
      let lastUiTick = Date.now();
      let lastTick = Date.now();
      chunksRef.current = [];

      const diagInterval = setInterval(async () => {
        if (pc.connectionState === "connected") {
          setNetDiag(await getWebRtcDiagnostics(pc));
        }
      }, 2000);

      pc.ontrack = (event) => {
        const stream = remoteStreamRef.current || new MediaStream();
        if (event.streams[0]) {
          event.streams[0].getTracks().forEach((t) => {
            if (!stream.getTracks().some((existing) => existing.id === t.id)) {
              stream.addTrack(t);
            }
          });
        } else {
          stream.addTrack(event.track);
        }
        remoteStreamRef.current = stream;
        setHasLiveMedia(true);
        setStatus("receiving");
        if (liveVideoRef.current) {
          liveVideoRef.current.srcObject = stream;
          liveVideoRef.current.play().catch(() => {});
        }
      };

      pc.ondatachannel = (event) => {
        const channel = event.channel;
        channel.binaryType = "arraybuffer";

        channel.onopen = async () => {
          setStatus("receiving");
          lastUiTick = Date.now();
          lastTick = Date.now();
          setNetDiag(await getWebRtcDiagnostics(pc));
        };

        channel.onmessage = async (msgEvent) => {
          if (typeof msgEvent.data === "string") {
            let parsed: any = null;
            if (msgEvent.data.startsWith("{")) {
              try {
                parsed = JSON.parse(msgEvent.data);
              } catch {}
            }
            if (parsed?.__CTRL__ === "PAUSE") {
              setStatus("paused");
              return;
            }
            if (parsed?.__CTRL__ === "RESUME") {
              setStatus("receiving");
              lastTick = Date.now();
              lastBytes = totalBytes;
              return;
            }
            if (msgEvent.data === "__EOF__" || parsed?.__EOF__) {
              clearInterval(diagInterval);
              setReceivedBytes(totalBytes);
              const blob = new Blob(chunksRef.current, {
                type: data.fileType || "application/octet-stream",
              });
              const url = window.URL.createObjectURL(blob);
              setDownloadUrl(url);
              setStatus("completed");

              let verified = false;
              if (parsed?.sha256) {
                const localHash = await computeSha256Hex(blob);
                if (localHash) {
                  verified = localHash === parsed.sha256;
                  setIntegrity(verified ? "verified" : "mismatch");
                }
              }
              addDropHistory({
                direction: "received",
                fileName: data.fileName,
                fileSize: data.fileSize || totalBytes,
                fileType: data.fileType || "application/octet-stream",
                code: id.toUpperCase(),
                verified,
              });
              playDropChime("complete");
              notifyDropEvent("PadX Drop Received", `"${data.fileName}" is ready!`);
              if (data.fileType === "text/padx-drop") {
                setReceivedText(await blob.text());
              } else {
                triggerBrowserDownload(url, data.fileName);
              }
              return;
            }
          } else if (msgEvent.data instanceof ArrayBuffer) {
            chunksRef.current.push(msgEvent.data);
            totalBytes += msgEvent.data.byteLength;

            const now = Date.now();
            if (now - lastUiTick >= 250) {
              setReceivedBytes(totalBytes);
              lastUiTick = now;
            }
            if (now - lastTick >= 400) {
              const deltaMB = (totalBytes - lastBytes) / (1024 * 1024);
              const deltaSec = (now - lastTick) / 1000;
              setSpeedMBps(Number((deltaMB / deltaSec).toFixed(2)));
              lastBytes = totalBytes;
              lastTick = now;
            }
          }
        };
      };

      pc.onicecandidate = (e) => {
        if (e.candidate) {
          addDoc(
            collection(db, "files", dropDocId, "receiverCandidates"),
            e.candidate.toJSON()
          ).catch(() => {});
        }
      };

      await pc.setRemoteDescription(new RTCSessionDescription(data.offer));
      const answer = await pc.createAnswer();
      await pc.setLocalDescription(answer);

      await setDoc(
        dropRef,
        { answer: { type: answer.type, sdp: answer.sdp } },
        { merge: true }
      );

      const unsubCandidates = onSnapshot(
        collection(db, "files", dropDocId, "senderCandidates"),
        (candSnap) => {
          candSnap.docChanges().forEach((change) => {
            if (change.type === "added") {
              pc.addIceCandidate(new RTCIceCandidate(change.doc.data())).catch(
                () => {}
              );
            }
          });
        }
      );

      const unsubRoom = onSnapshot(dropRef, (roomSnap) => {
        if (!roomSnap.exists() && totalBytes < (data.fileSize || 1)) {
          setStatus("error");
          setErrorMsg("Sender disconnected before transfer finished.");
        }
      });

      cleanupRef.current = () => {
        clearInterval(diagInterval);
        unsubCandidates();
        unsubRoom();
      };
    } catch (err: any) {
      setStatus("error");
      setErrorMsg("P2P connection failed: " + (err?.message || "Unknown error"));
    }
  };

  useEffect(() => {
    setCanReturn(typeof window !== "undefined" && window.history.length > 1);
    if (startedRef.current) return;
    startedRef.current = true;

    const startReceiver = async () => {
      try {
        const dropDocId = `beam_${id.toUpperCase()}`;
        const dropRef = doc(db, "files", dropDocId);
        const snap = await getDoc(dropRef);

        if (!snap.exists()) {
          setStatus("error");
          setErrorMsg(
            "This P2P Drop session does not exist or the sender closed the tab."
          );
          return;
        }

        const data = snap.data();
        if (!data.offer) {
          setStatus("error");
          setErrorMsg("Sender offer not ready yet. Please refresh in a moment.");
          return;
        }

        setMeta({
          fileName: data.fileName,
          fileSize: data.fileSize,
          fileType: data.fileType || "application/octet-stream",
        });

        if (data.pinHash) {
          pendingDropDataRef.current = { dropDocId, data };
          setStatus("pin");
          return;
        }

        await connectPeer(dropDocId, data);
      } catch (err: any) {
        setStatus("error");
        setErrorMsg("P2P connection failed: " + (err?.message || "Unknown error"));
      }
    };

    startReceiver();

    return () => {
      cleanupRef.current?.();
      pcRef.current?.close();
    };
  }, [id]);

  const handleVerifyPin = async (e: React.FormEvent) => {
    e.preventDefault();
    const pending = pendingDropDataRef.current;
    if (!pending || !pinInput.trim()) return;
    const hashed = await hashPasscode(pinInput.trim());
    if (hashed !== pending.data.pinHash) {
      setPinError("Incorrect PIN. Try again.");
      return;
    }
    setPinError(null);
    await connectPeer(pending.dropDocId, pending.data);
  };

  const progress =
    meta && meta.fileSize > 0
      ? Math.min(100, Math.round((receivedBytes / meta.fileSize) * 100))
      : 0;
  const eta =
    meta && status === "receiving"
      ? formatEta(meta.fileSize - receivedBytes, speedMBps)
      : "";
  const dropUrl =
    typeof window !== "undefined" ? `${window.location.origin}/drop/${id.toUpperCase()}` : "";

  return (
    <div className="min-h-screen bg-background text-foreground flex flex-col items-center py-6 px-4 sm:px-6 font-sans relative overflow-y-auto">
      <div className="w-full max-w-md sm:max-w-lg flex items-center justify-between mb-4 pt-2">
        <div className="flex items-center gap-2.5">
          {canReturn && (
            <button
              onClick={() => router.back()}
              className="flex items-center gap-1.5 px-3.5 py-2 rounded-full glass-clear hover:glass-frosted border border-slate-300 dark:border-white/15 text-xs font-semibold"
              title="Return"
            >
              <ChevronLeft size={16} />
              <span>Return</span>
            </button>
          )}
          <PadXLogo size="sm" />
        </div>
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => {
              const next = !alertMuted;
              setAlertMuted(next);
              setDropMuted(next);
            }}
            className="p-2 rounded-full glass-clear hover:glass-frosted border border-slate-300 dark:border-white/15 transition-all"
            title={alertMuted ? "Unmute Drop Alerts" : "Mute Drop Alerts"}
          >
            {alertMuted ? <BellOff size={16} className="text-slate-400" /> : <Bell size={16} />}
          </button>
          <ThemeToggle />
        </div>
      </div>

      <div className="w-full max-w-md sm:max-w-lg flex flex-col items-center gap-3 my-auto">
        {status === "pin" ? (
          <form
            onSubmit={handleVerifyPin}
            className="w-full glass-frosted border border-slate-300 dark:border-white/20 rounded-3xl p-8 shadow-2xl flex flex-col items-center text-center gap-5"
          >
            <div className="w-16 h-16 rounded-2xl glass-clear border border-slate-300 dark:border-white/20 flex items-center justify-center">
              <Lock size={28} />
            </div>
            <div>
              <h1 className="text-xl font-extrabold">Drop PIN Required</h1>
              <p className="text-xs text-slate-600 dark:text-gray-400 mt-1">
                {meta?.fileName} ({meta ? formatSize(meta.fileSize) : ""})
              </p>
            </div>
            <input
              type="password"
              inputMode="numeric"
              maxLength={8}
              value={pinInput}
              onChange={(e) => setPinInput(e.target.value)}
              placeholder="Enter PIN"
              autoFocus
              className="w-full px-4 py-3 rounded-2xl glass-clear border border-slate-300 dark:border-white/20 outline-none text-center font-mono text-xl font-bold tracking-[0.3em]"
            />
            {pinError && <p className="text-xs text-red-500 font-semibold">{pinError}</p>}
            <button
              type="submit"
              disabled={!pinInput.trim()}
              className="w-full py-3 rounded-2xl bg-slate-900 text-white dark:bg-white dark:text-black font-bold text-xs disabled:opacity-40"
            >
              Unlock &amp; Stream File
            </button>
          </form>
        ) : status === "error" ? (
          <div className="w-full glass-frosted border border-slate-300 dark:border-white/20 rounded-3xl p-8 shadow-2xl flex flex-col items-center text-center gap-5">
            <div className="w-16 h-16 rounded-2xl bg-red-500/10 border border-red-500/20 flex items-center justify-center">
              <AlertTriangle size={30} className="text-red-500 dark:text-red-400" />
            </div>
            <div>
              <h1 className="text-xl font-extrabold">Drop Unavailable</h1>
              <p className="text-xs text-slate-600 dark:text-gray-400 mt-2 leading-relaxed">
                {errorMsg}
              </p>
            </div>
            <button
              onClick={() => (canReturn ? router.back() : router.push("/drop"))}
              className="px-6 py-2.5 rounded-xl bg-slate-900 text-white dark:bg-white dark:text-black font-bold text-xs"
            >
              {canReturn ? "Return" : "Open PadX Drop"}
            </button>
          </div>
        ) : (
          <>
            <div className="w-full glass-frosted border border-slate-300/80 dark:border-white/20 rounded-2xl px-4 py-3 flex items-center justify-between gap-3 shadow-lg">
              <div className="flex items-center gap-2.5 min-w-0">
                <div className="w-9 h-9 rounded-xl glass-clear border border-slate-300 dark:border-white/15 flex items-center justify-center shrink-0">
                  {status === "completed" ? (
                    <CheckCircle2 size={18} className="text-emerald-600 dark:text-emerald-400" />
                  ) : status === "paused" ? (
                    <Pause size={18} className="text-amber-500" />
                  ) : status === "receiving" ? (
                    <Radio size={18} className="text-emerald-500 animate-pulse" />
                  ) : (
                    <Loader2 size={18} className="animate-spin" />
                  )}
                </div>
                <div className="min-w-0">
                  <div className="flex items-center gap-1.5">
                    <p className="text-xs font-extrabold truncate">
                      {meta?.fileName || "Connecting to sender..."}
                    </p>
                    {integrity === "verified" && (
                      <span className="inline-flex items-center gap-0.5 text-[9px] font-mono font-bold text-emerald-600 dark:text-emerald-400 shrink-0">
                        <ShieldCheck size={11} /> SHA-256
                      </span>
                    )}
                    {integrity === "mismatch" && (
                      <span className="text-[9px] font-mono font-bold text-red-500 shrink-0">
                        Hash Mismatch
                      </span>
                    )}
                  </div>
                  <p className="text-[11px] font-mono text-slate-600 dark:text-gray-400 truncate">
                    {meta
                      ? `${formatSize(receivedBytes)} / ${formatSize(meta.fileSize)}${
                          status === "receiving" && speedMBps > 0 ? ` • ${speedMBps} MB/s` : ""
                        }${eta ? ` • ${eta}` : ""}${
                          netDiag ? ` • ${netDiag.connectionType}${netDiag.rttMs !== null ? ` ${netDiag.rttMs}ms` : ""}` : ""
                        }`
                      : "Establishing encrypted tunnel..."}
                  </p>
                </div>
              </div>
              {status === "completed" && downloadUrl && meta ? (
                <div className="flex items-center gap-1.5 shrink-0">
                  <button
                    onClick={() => setShowPreview(true)}
                    className="px-3 py-2 rounded-xl glass-clear hover:glass-frosted border border-slate-300 dark:border-white/20 font-bold text-xs flex items-center gap-1"
                    title="Preview File"
                  >
                    <Eye size={13} />
                  </button>
                  <button
                    onClick={() => triggerBrowserDownload(downloadUrl, meta.fileName)}
                    className="px-3.5 py-2 rounded-xl bg-slate-900 text-white dark:bg-white dark:text-black font-bold text-xs flex items-center gap-1.5 hover:opacity-90"
                  >
                    <Download size={13} /> Save
                  </button>
                </div>
              ) : (
                <span className="text-xs font-mono font-bold px-2.5 py-1 rounded-lg glass-clear border border-slate-300/60 dark:border-white/15 shrink-0">
                  {progress}%
                </span>
              )}
            </div>

            {hasLiveMedia && (
              <div className="w-full rounded-2xl overflow-hidden border border-white/20 bg-black relative shadow-xl">
                <video
                  ref={liveVideoRef}
                  autoPlay
                  playsInline
                  controls
                  muted={liveMuted}
                  className="w-full max-h-[52vh] object-contain"
                />
                <span className="absolute top-2.5 left-2.5 px-2.5 py-0.5 rounded-full bg-red-500 text-white text-[10px] font-bold uppercase tracking-wider animate-pulse">
                  Live Stream
                </span>
                {liveMuted && (
                  <button
                    type="button"
                    onClick={() => {
                      setLiveMuted(false);
                      if (liveVideoRef.current) {
                        liveVideoRef.current.muted = false;
                        liveVideoRef.current.play().catch(() => {});
                      }
                    }}
                    className="absolute top-2.5 right-2.5 px-3 py-1 rounded-full bg-white text-black text-[10px] font-bold shadow-md"
                  >
                    Tap to Unmute
                  </button>
                )}
              </div>
            )}

            {receivedText !== null && (
              <div className="w-full glass-frosted border border-slate-300/80 dark:border-white/20 rounded-2xl p-4 space-y-3 shadow-lg">
                <pre className="w-full max-h-56 overflow-auto text-xs font-mono whitespace-pre-wrap break-words p-3 rounded-xl glass-clear border border-white/10">
                  {receivedText}
                </pre>
                <div className="flex items-center gap-2">
                  <button
                    onClick={() => {
                      navigator.clipboard.writeText(receivedText);
                      setCopiedText(true);
                      setTimeout(() => setCopiedText(false), 2000);
                    }}
                    className="flex-1 py-2 rounded-xl bg-slate-900 text-white dark:bg-white dark:text-black font-bold text-xs flex items-center justify-center gap-1.5"
                  >
                    {copiedText ? <Check size={13} /> : <Copy size={13} />}
                    {copiedText ? "Copied" : "Copy Text"}
                  </button>
                  {/^https?:\/\/\S+$/i.test(receivedText.trim()) && (
                    <a
                      href={receivedText.trim()}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="px-3.5 py-2 rounded-xl glass-clear border border-slate-300 dark:border-white/20 text-xs font-bold flex items-center gap-1.5"
                    >
                      <ExternalLink size={13} /> Open
                    </a>
                  )}
                </div>
              </div>
            )}

            <ThermalReceipt
              title="*** PADX DROP ***"
              subtitle={meta?.fileName || `CODE: ${id.toUpperCase()}`}
              meta={
                meta
                  ? `${formatSize(meta.fileSize)} • CODE: ${id.toUpperCase()}`
                  : `CODE: ${id.toUpperCase()}`
              }
              statusLabel="TUNNEL:"
              statusValue={
                netDiag
                  ? `${netDiag.connectionType}${netDiag.rttMs !== null ? ` (${netDiag.rttMs}ms)` : ""}`
                  : status.toUpperCase()
              }
              qrValue={dropUrl || `https://padx.vercel.app/drop/${id.toUpperCase()}`}
              qrSize={200}
              scanInstruction="DIRECT WEBRTC P2P STREAM"
              showLoaderOverlay={(status === "connecting" || status === "receiving") && !hasLiveMedia}
              progress={{
                percent: hasLiveMedia ? 100 : progress,
                label:
                  hasLiveMedia
                    ? "Streaming live WebRTC media..."
                    : status === "connecting"
                      ? "Establishing encrypted peer-to-peer tunnel..."
                      : status === "paused"
                        ? `Paused by sender at ${progress}%`
                        : status === "receiving"
                          ? `${progress}% streamed${speedMBps > 0 ? ` • ${speedMBps} MB/s` : ""}${eta ? ` • ${eta}` : ""}`
                          : integrity === "verified"
                            ? "100% Complete • SHA-256 Verified!"
                            : "100% Complete — Download started!",
              }}
            />
          </>
        )}
      </div>

      {meta && (
        <DropPreviewModal
          isOpen={showPreview}
          onClose={() => setShowPreview(false)}
          url={downloadUrl}
          fileName={meta.fileName}
          fileType={meta.fileType}
          fileSize={meta.fileSize}
        />
      )}
    </div>
  );
}
