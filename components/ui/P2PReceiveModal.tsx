"use client";

import React, { useEffect, useRef, useState } from "react";
import { doc, getDoc, setDoc, onSnapshot, collection, addDoc } from "firebase/firestore";
import { db } from "@/lib/firebase";
import {
  formatSize,
  formatEta,
  hashPasscode,
  triggerBrowserDownload,
  DROP_ICE_SERVERS,
  computeSha256Hex,
  getWebRtcDiagnostics,
} from "@/lib/fileUtils";
import QrScannerModal from "./QrScannerModal";
import DropPreviewModal from "./DropPreviewModal";
import { addDropHistory } from "@/lib/dropHistory";
import {
  Radio,
  Download,
  Loader2,
  CheckCircle2,
  AlertTriangle,
  ShieldCheck,
  X,
  ArrowRight,
  ArrowLeft,
  Lock,
  UploadCloud,
  QrCode,
  Eye,
  Pause,
  Copy,
  Check,
} from "lucide-react";

interface P2PReceiveModalProps {
  isOpen: boolean;
  onClose: () => void;
  onSaveToPad?: (file: File) => void;
}

export default function P2PReceiveModal({ isOpen, onClose, onSaveToPad }: P2PReceiveModalProps) {
  const [codeInput, setCodeInput] = useState("");
  const [activeCode, setActiveCode] = useState<string | null>(null);
  const [meta, setMeta] = useState<{ fileName: string; fileSize: number; fileType: string } | null>(null);
  const [status, setStatus] = useState<"idle" | "pin" | "connecting" | "receiving" | "paused" | "completed" | "error">("idle");
  const [pinInput, setPinInput] = useState("");
  const [pinError, setPinError] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [receivedBytes, setReceivedBytes] = useState(0);
  const [speedMBps, setSpeedMBps] = useState(0);
  const [downloadUrl, setDownloadUrl] = useState<string | null>(null);
  const [savedToPad, setSavedToPad] = useState(false);
  const [showQrScanner, setShowQrScanner] = useState(false);
  const [integrity, setIntegrity] = useState<"none" | "verified" | "mismatch">("none");
  const [netDiag, setNetDiag] = useState<{ connectionType: string; rttMs: number | null } | null>(null);
  const [showPreview, setShowPreview] = useState(false);
  const [receivedText, setReceivedText] = useState<string | null>(null);
  const [copiedText, setCopiedText] = useState(false);

  const chunksRef = useRef<ArrayBuffer[]>([]);
  const receivedBlobRef = useRef<Blob | null>(null);
  const pendingBeamDataRef = useRef<{ beamDocId: string; data: any } | null>(null);
  const pcRef = useRef<RTCPeerConnection | null>(null);
  const cleanupRef = useRef<(() => void) | null>(null);

  const resetConnection = () => {
    cleanupRef.current?.();
    cleanupRef.current = null;
    pcRef.current?.close();
    pcRef.current = null;
    chunksRef.current = [];
    receivedBlobRef.current = null;
    pendingBeamDataRef.current = null;
    if (downloadUrl && downloadUrl.startsWith("blob:")) {
      window.URL.revokeObjectURL(downloadUrl);
    }
    setDownloadUrl(null);
    setMeta(null);
    setReceivedBytes(0);
    setSpeedMBps(0);
    setErrorMsg(null);
    setPinInput("");
    setPinError(null);
    setSavedToPad(false);
    setIntegrity("none");
    setNetDiag(null);
    setShowPreview(false);
    setReceivedText(null);
    setCopiedText(false);
    setStatus("idle");
    setActiveCode(null);
  };

  useEffect(() => {
    if (!isOpen) {
      resetConnection();
      setCodeInput("");
    }
    return () => {
      cleanupRef.current?.();
      pcRef.current?.close();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isOpen]);

  const connectPeer = async (beamDocId: string, data: any) => {
    setStatus("connecting");
    try {
      const beamRef = doc(db, "files", beamDocId);
      const pc = new RTCPeerConnection(DROP_ICE_SERVERS);
      pcRef.current = pc;

      let totalBytes = 0;
      let lastBytes = 0;
      let lastUiTick = Date.now();
      let lastSpeedTick = Date.now();

      const diagInterval = setInterval(async () => {
        if (pc.connectionState === "connected") {
          setNetDiag(await getWebRtcDiagnostics(pc));
        }
      }, 2000);

      pc.ondatachannel = (event) => {
        const channel = event.channel;
        channel.binaryType = "arraybuffer";

        channel.onopen = async () => {
          setStatus("receiving");
          lastUiTick = Date.now();
          lastSpeedTick = Date.now();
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
              lastSpeedTick = Date.now();
              lastBytes = totalBytes;
              return;
            }
            if (msgEvent.data === "__EOF__" || parsed?.__EOF__) {
              clearInterval(diagInterval);
              setReceivedBytes(totalBytes);
              const blob = new Blob(chunksRef.current, {
                type: data.fileType || "application/octet-stream",
              });
              receivedBlobRef.current = blob;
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
                code: beamDocId.replace(/^beam_/, ""),
                verified,
              });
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
            if (now - lastSpeedTick >= 400) {
              const deltaMB = (totalBytes - lastBytes) / (1024 * 1024);
              const deltaSec = (now - lastSpeedTick) / 1000;
              setSpeedMBps(Number((deltaMB / deltaSec).toFixed(2)));
              lastBytes = totalBytes;
              lastSpeedTick = now;
            }
          }
        };
      };

      pc.onicecandidate = (e) => {
        if (e.candidate) {
          addDoc(collection(db, "files", beamDocId, "receiverCandidates"), e.candidate.toJSON()).catch(() => {});
        }
      };

      await pc.setRemoteDescription(new RTCSessionDescription(data.offer));
      const answer = await pc.createAnswer();
      await pc.setLocalDescription(answer);
      await setDoc(beamRef, { answer: { type: answer.type, sdp: answer.sdp } }, { merge: true });

      const unsubCandidates = onSnapshot(collection(db, "files", beamDocId, "senderCandidates"), (candSnap) => {
        candSnap.docChanges().forEach((change) => {
          if (change.type === "added") {
            pc.addIceCandidate(new RTCIceCandidate(change.doc.data())).catch(() => {});
          }
        });
      });

      const unsubRoom = onSnapshot(beamRef, (roomSnap) => {
        if (!roomSnap.exists()) {
          if (data.isLiveStream) {
            setStatus("error");
            setErrorMsg(
              data.fileType === "remote-desktop/webrtc"
                ? "Remote session ended by host."
                : "Host ended the live stream."
            );
          } else if (totalBytes < (data.fileSize || 1)) {
            setStatus("error");
            setErrorMsg(
              data.fileType === "text/padx-drop"
                ? "Sender closed the text drop before delivery."
                : "Sender disconnected before transfer finished."
            );
          }
          return;
        }
        const roomData = roomSnap.data();
        if (data.isLiveStream && typeof roomData?.paused === "boolean") {
          setStatus(roomData.paused ? "paused" : "receiving");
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

  const startReceive = async (code: string) => {
    const cleaned = code.trim().toUpperCase();
    if (!cleaned) return;
    setActiveCode(cleaned);
    setStatus("connecting");
    setErrorMsg(null);
    setPinError(null);
    setReceivedBytes(0);
    setSpeedMBps(0);
    setSavedToPad(false);
    setIntegrity("none");
    setNetDiag(null);
    chunksRef.current = [];
    receivedBlobRef.current = null;

    try {
      const beamDocId = `beam_${cleaned}`;
      const beamRef = doc(db, "files", beamDocId);
      const snap = await getDoc(beamRef);

      if (!snap.exists()) {
        setStatus("error");
        setErrorMsg("Drop code not found or sender closed their tab.");
        return;
      }

      const data = snap.data();
      if (!data.offer) {
        setStatus("error");
        setErrorMsg("Sender is still initializing. Try again in a second.");
        return;
      }

      setMeta({
        fileName: data.fileName,
        fileSize: data.fileSize,
        fileType: data.fileType || "application/octet-stream",
      });

      if (data.pinHash) {
        pendingBeamDataRef.current = { beamDocId, data };
        setStatus("pin");
        return;
      }

      await connectPeer(beamDocId, data);
    } catch (err: any) {
      setStatus("error");
      setErrorMsg("P2P connection failed: " + (err?.message || "Unknown error"));
    }
  };

  const handleVerifyPin = async (e: React.FormEvent) => {
    e.preventDefault();
    const pending = pendingBeamDataRef.current;
    if (!pending || !pinInput.trim()) return;
    const hashed = await hashPasscode(pinInput.trim());
    if (hashed !== pending.data.pinHash) {
      setPinError("Incorrect PIN. Try again.");
      return;
    }
    setPinError(null);
    await connectPeer(pending.beamDocId, pending.data);
  };

  const handleSaveToPadClick = () => {
    if (!onSaveToPad || !receivedBlobRef.current || !meta) return;
    const file = new File([receivedBlobRef.current], meta.fileName, {
      type: meta.fileType || "application/octet-stream",
    });
    setSavedToPad(true);
    onSaveToPad(file);
  };

  if (!isOpen) return null;

  const progress =
    meta && meta.fileSize > 0 ? Math.min(100, Math.round((receivedBytes / meta.fileSize) * 100)) : 0;
  const eta =
    meta && status === "receiving" ? formatEta(meta.fileSize - receivedBytes, speedMBps) : "";

  return (
    <div
      onClick={onClose}
      className="fixed inset-0 z-[120] bg-slate-900/40 dark:bg-black/80 backdrop-blur-xl flex items-center justify-center p-4 animate-in fade-in duration-150"
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="w-full max-w-md glass-frosted border border-slate-300 dark:border-white/20 rounded-3xl p-6 shadow-2xl flex flex-col items-center text-center gap-4 animate-in zoom-in-95 duration-150"
      >
        <div className="w-full flex items-center justify-between">
          <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full glass-clear border border-slate-300 dark:border-white/15 text-[10px] font-bold uppercase tracking-wider text-slate-900 dark:text-white">
            <ShieldCheck size={12} /> Receive P2P Drop
          </span>
          <button
            onClick={onClose}
            className="p-1.5 rounded-full glass-clear hover:glass-frosted text-slate-500 hover:text-slate-900 dark:text-gray-400 dark:hover:text-white"
            title="Close"
          >
            <X size={18} />
          </button>
        </div>

        {status === "idle" ? (
          <form
            onSubmit={(e) => {
              e.preventDefault();
              startReceive(codeInput);
            }}
            className="w-full flex flex-col gap-4"
          >
            <div className="space-y-1">
              <h3 className="text-lg font-extrabold text-slate-900 dark:text-white">Enter 6-Digit Drop Code</h3>
              <p className="text-xs text-slate-600 dark:text-gray-400">
                Stream any file directly from the sender without leaving your pad.
              </p>
            </div>
            <div className="w-full relative">
              <input
                type="text"
                value={codeInput}
                onChange={(e) => setCodeInput(e.target.value.toUpperCase())}
                placeholder="e.g. K9M2X4"
                maxLength={12}
                autoFocus
                className="w-full px-4 py-3 pr-12 rounded-2xl glass-clear border border-slate-300 dark:border-white/20 focus:border-slate-500 dark:focus:border-white/50 outline-none text-center font-mono text-xl font-extrabold tracking-[0.25em] uppercase text-slate-900 dark:text-white"
              />
              <button
                type="button"
                onClick={() => setShowQrScanner(true)}
                className="absolute right-2.5 top-1/2 -translate-y-1/2 p-2 rounded-xl glass-clear hover:glass-frosted border border-slate-300/70 dark:border-white/15 text-slate-600 dark:text-gray-300"
                title="Scan Drop QR Code"
              >
                <QrCode size={15} />
              </button>
            </div>
            <button
              type="submit"
              disabled={!codeInput.trim()}
              className="w-full py-3 rounded-2xl bg-slate-900 text-white dark:bg-white dark:text-black font-bold text-xs flex items-center justify-center gap-2 hover:opacity-90 disabled:opacity-40 transition-all"
            >
              <span>Connect &amp; Stream</span>
              <ArrowRight size={14} />
            </button>
          </form>
        ) : status === "pin" ? (
          <form onSubmit={handleVerifyPin} className="w-full flex flex-col items-center gap-4 py-1">
            <div className="w-14 h-14 rounded-2xl glass-clear border border-slate-300 dark:border-white/20 flex items-center justify-center">
              <Lock size={24} className="text-slate-900 dark:text-white" />
            </div>
            <div>
              <h3 className="text-base font-extrabold text-slate-900 dark:text-white">Drop PIN Required</h3>
              <p className="text-xs text-slate-600 dark:text-gray-400 mt-0.5 truncate max-w-xs">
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
              className="w-full px-4 py-3 rounded-2xl glass-clear border border-slate-300 dark:border-white/20 outline-none text-center font-mono text-xl font-bold tracking-[0.3em] text-slate-900 dark:text-white"
            />
            {pinError && <p className="text-xs text-red-500 font-semibold">{pinError}</p>}
            <button
              type="submit"
              disabled={!pinInput.trim()}
              className="w-full py-3 rounded-2xl bg-slate-900 text-white dark:bg-white dark:text-black font-bold text-xs disabled:opacity-40"
            >
              Unlock &amp; Stream
            </button>
          </form>
        ) : status === "error" ? (
          <div className="w-full flex flex-col items-center gap-4 py-2">
            <div className="w-14 h-14 rounded-2xl bg-red-500/10 border border-red-500/20 flex items-center justify-center">
              <AlertTriangle size={26} className="text-red-500 dark:text-red-400" />
            </div>
            <div>
              <h3 className="text-base font-extrabold text-slate-900 dark:text-white">Drop Unavailable</h3>
              <p className="text-xs text-slate-600 dark:text-gray-400 mt-1">{errorMsg}</p>
            </div>
            <div className="w-full flex gap-2">
              <button
                onClick={resetConnection}
                className="flex-1 py-2.5 rounded-xl glass-clear border border-slate-300 dark:border-white/15 text-xs font-bold text-slate-900 dark:text-white flex items-center justify-center gap-1.5"
              >
                <ArrowLeft size={13} /> Try Another Code
              </button>
              <button
                onClick={onClose}
                className="flex-1 py-2.5 rounded-xl bg-slate-900 text-white dark:bg-white dark:text-black font-bold text-xs"
              >
                Return to Files
              </button>
            </div>
          </div>
        ) : (
          <div className="w-full flex flex-col items-center gap-4 py-1">
            <div className="w-14 h-14 rounded-2xl glass-clear border border-slate-300 dark:border-white/15 flex items-center justify-center">
              {status === "completed" ? (
                <CheckCircle2 size={28} className="text-emerald-600 dark:text-emerald-400" />
              ) : status === "paused" ? (
                <Pause size={26} className="text-amber-500" />
              ) : status === "receiving" ? (
                <Radio size={28} className="text-slate-900 dark:text-white animate-pulse" />
              ) : (
                <Loader2 size={26} className="animate-spin text-slate-900 dark:text-white" />
              )}
            </div>
            <div className="w-full">
              <p className="text-xs font-mono text-slate-500 dark:text-gray-400">
                CODE: {activeCode}
                {netDiag ? ` • ${netDiag.connectionType}${netDiag.rttMs !== null ? ` (${netDiag.rttMs}ms)` : ""}` : ""}
              </p>
              <h3 className="text-base font-extrabold text-slate-900 dark:text-white break-all mt-0.5">
                {meta?.fileName || "Connecting to sender..."}
              </h3>
              {meta && (
                <p className="text-xs font-mono text-slate-600 dark:text-gray-400 mt-1">
                  {formatSize(receivedBytes)} / {formatSize(meta.fileSize)}
                  {status === "receiving" && speedMBps > 0 ? ` • ${speedMBps} MB/s` : ""}
                  {eta ? ` • ${eta}` : ""}
                  {integrity === "verified" ? " • SHA-256 Verified" : ""}
                </p>
              )}
            </div>
            <div className="w-full space-y-1.5">
              <div className="w-full bg-slate-300/60 dark:bg-white/10 rounded-full h-2.5 overflow-hidden">
                <div
                  className="bg-slate-900 dark:bg-white h-full rounded-full"
                  style={{ width: `${Math.max(4, progress)}%` }}
                />
              </div>
              <p className="text-[11px] font-mono text-slate-600 dark:text-gray-400">
                {status === "connecting" && "Establishing encrypted peer-to-peer tunnel..."}
                {status === "paused" && `Paused by sender at ${progress}%`}
                {status === "receiving" && `${progress}% streamed directly`}
                {status === "completed" && "100% Complete — Download started!"}
              </p>
            </div>
            {receivedText !== null && (
              <div className="w-full space-y-2 text-left">
                <pre className="w-full max-h-40 overflow-auto text-xs font-mono whitespace-pre-wrap break-words p-3 rounded-xl glass-clear border border-slate-300/60 dark:border-white/15">
                  {receivedText}
                </pre>
                <button
                  onClick={() => {
                    navigator.clipboard.writeText(receivedText);
                    setCopiedText(true);
                    setTimeout(() => setCopiedText(false), 2000);
                  }}
                  className="w-full py-2 rounded-xl bg-slate-900 text-white dark:bg-white dark:text-black font-bold text-xs flex items-center justify-center gap-1.5"
                >
                  {copiedText ? <Check size={13} /> : <Copy size={13} />}
                  {copiedText ? "Copied" : "Copy Text"}
                </button>
              </div>
            )}

            <div className="w-full flex flex-wrap gap-2">
              {status === "completed" && downloadUrl && meta && (
                <>
                  <button
                    onClick={() => setShowPreview(true)}
                    className="py-2.5 px-3 rounded-xl glass-clear border border-slate-300 dark:border-white/15 font-bold text-xs text-slate-900 dark:text-white flex items-center justify-center gap-1"
                    title="Preview File"
                  >
                    <Eye size={14} /> Preview
                  </button>
                  <button
                    onClick={() => triggerBrowserDownload(downloadUrl, meta.fileName)}
                    className="flex-1 py-2.5 px-3 rounded-xl bg-slate-900 text-white dark:bg-white dark:text-black font-bold text-xs flex items-center justify-center gap-1.5"
                  >
                    <Download size={14} /> Download
                  </button>
                </>
              )}
              {status === "completed" && onSaveToPad && meta && (
                <button
                  onClick={handleSaveToPadClick}
                  disabled={savedToPad}
                  className="flex-1 py-2.5 px-3 rounded-xl glass-clear hover:glass-frosted border border-emerald-500/40 text-emerald-700 dark:text-emerald-400 font-bold text-xs flex items-center justify-center gap-1.5 disabled:opacity-50"
                >
                  <UploadCloud size={14} /> {savedToPad ? "Saving..." : "Save to Pad"}
                </button>
              )}
              <button
                onClick={onClose}
                className="flex-1 py-2.5 px-3 rounded-xl glass-clear border border-slate-300 dark:border-white/15 font-bold text-xs text-slate-900 dark:text-white"
              >
                Return
              </button>
            </div>
          </div>
        )}
      </div>

      <QrScannerModal
        isOpen={showQrScanner}
        onClose={() => setShowQrScanner(false)}
        onScan={(decoded) => {
          setShowQrScanner(false);
          const match = decoded.match(/\/(?:drop|beam)\/([A-Za-z0-9]+)/);
          const extracted = (match ? match[1] : decoded.trim()).toUpperCase();
          if (extracted) {
            setCodeInput(extracted);
            startReceive(extracted);
          }
        }}
      />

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
