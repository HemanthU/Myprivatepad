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
import { formatSize, triggerBrowserDownload } from "@/lib/fileUtils";
import {
  Radio,
  Download,
  Loader2,
  CheckCircle2,
  AlertTriangle,
  ShieldCheck,
  ChevronLeft,
} from "lucide-react";

const ICE_SERVERS: RTCConfiguration = {
  iceServers: [
    { urls: "stun:stun.l.google.com:19302" },
    { urls: "stun:stun1.l.google.com:19302" },
  ],
};

export default function P2PBeamReceiverPage() {
  const params = useParams();
  const router = useRouter();
  const id = params.id as string;

  const [meta, setMeta] = useState<{
    fileName: string;
    fileSize: number;
    fileType: string;
  } | null>(null);
  const [status, setStatus] = useState<
    "connecting" | "receiving" | "completed" | "error"
  >("connecting");
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [receivedBytes, setReceivedBytes] = useState(0);
  const [speedMBps, setSpeedMBps] = useState(0);
  const [downloadUrl, setDownloadUrl] = useState<string | null>(null);

  const chunksRef = useRef<ArrayBuffer[]>([]);
  const pcRef = useRef<RTCPeerConnection | null>(null);
  const startedRef = useRef(false);

  useEffect(() => {
    if (startedRef.current) return;
    startedRef.current = true;

    let unsubCandidates: (() => void) | null = null;
    let unsubRoom: (() => void) | null = null;

    const startReceiver = async () => {
      try {
        const beamDocId = `beam_${id.toUpperCase()}`;
        const beamRef = doc(db, "files", beamDocId);
        const snap = await getDoc(beamRef);

        if (!snap.exists()) {
          setStatus("error");
          setErrorMsg(
            "This P2P Beam session does not exist or the sender closed the tab."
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

        const pc = new RTCPeerConnection(ICE_SERVERS);
        pcRef.current = pc;

        let totalBytes = 0;
        let lastBytes = 0;
        let lastUiTick = Date.now();
        let lastTick = Date.now();
        chunksRef.current = [];

        pc.ondatachannel = (event) => {
          const channel = event.channel;
          channel.binaryType = "arraybuffer";

          channel.onopen = () => {
            setStatus("receiving");
            lastUiTick = Date.now();
            lastTick = Date.now();
          };

          channel.onmessage = (msgEvent) => {
            if (typeof msgEvent.data === "string") {
              if (msgEvent.data === "__EOF__") {
                setReceivedBytes(totalBytes);
                const blob = new Blob(chunksRef.current, {
                  type: data.fileType || "application/octet-stream",
                });
                const url = window.URL.createObjectURL(blob);
                setDownloadUrl(url);
                setStatus("completed");
                triggerBrowserDownload(url, data.fileName);
                return;
              }
            } else if (msgEvent.data instanceof ArrayBuffer) {
              chunksRef.current.push(msgEvent.data);
              totalBytes += msgEvent.data.byteLength;

              const now = Date.now();
              if (now - lastUiTick >= 150) {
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
              collection(db, "files", beamDocId, "receiverCandidates"),
              e.candidate.toJSON()
            ).catch(() => {});
          }
        };

        await pc.setRemoteDescription(new RTCSessionDescription(data.offer));
        const answer = await pc.createAnswer();
        await pc.setLocalDescription(answer);

        await setDoc(
          beamRef,
          { answer: { type: answer.type, sdp: answer.sdp } },
          { merge: true }
        );

        unsubCandidates = onSnapshot(
          collection(db, "files", beamDocId, "senderCandidates"),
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

        unsubRoom = onSnapshot(beamRef, (roomSnap) => {
          if (!roomSnap.exists() && totalBytes < (data.fileSize || 1)) {
            setStatus("error");
            setErrorMsg("Sender disconnected before transfer finished.");
          }
        });
      } catch (err: any) {
        setStatus("error");
        setErrorMsg("P2P connection failed: " + (err?.message || "Unknown error"));
      }
    };

    startReceiver();

    return () => {
      if (unsubCandidates) unsubCandidates();
      if (unsubRoom) unsubRoom();
      pcRef.current?.close();
    };
  }, [id]);

  const progress =
    meta && meta.fileSize > 0
      ? Math.min(100, Math.round((receivedBytes / meta.fileSize) * 100))
      : 0;

  return (
    <div className="min-h-screen bg-background text-foreground flex flex-col items-center justify-center p-6 font-sans relative">
      <div className="absolute top-4 left-4">
        <button
          onClick={() => (window.history.length > 1 ? router.back() : router.push("/"))}
          className="flex items-center gap-1.5 px-3 py-2 rounded-full glass-clear hover:glass-frosted border border-slate-300 dark:border-white/15 text-xs font-semibold"
          title="Return"
        >
          <ChevronLeft size={16} />
          <span>Return</span>
        </button>
      </div>
      <div className="absolute top-4 right-4">
        <ThemeToggle />
      </div>

      <div className="w-full max-w-md glass-frosted border border-slate-300 dark:border-white/20 rounded-3xl p-8 shadow-2xl flex flex-col items-center text-center gap-5">
        {status === "error" ? (
          <>
            <div className="w-16 h-16 rounded-2xl bg-red-500/10 border border-red-500/20 flex items-center justify-center">
              <AlertTriangle size={30} className="text-red-500 dark:text-red-400" />
            </div>
            <div>
              <h1 className="text-xl font-extrabold">Beam Unavailable</h1>
              <p className="text-xs text-slate-600 dark:text-gray-400 mt-2 leading-relaxed">
                {errorMsg}
              </p>
            </div>
            <button
              onClick={() => (window.history.length > 1 ? router.back() : router.push("/"))}
              className="px-6 py-2.5 rounded-xl bg-slate-900 text-white dark:bg-white dark:text-black font-bold text-xs"
            >
              Return
            </button>
          </>
        ) : (
          <>
            <div className="w-16 h-16 rounded-2xl glass-clear border border-slate-300 dark:border-white/15 flex items-center justify-center">
              {status === "completed" ? (
                <CheckCircle2 size={32} className="text-emerald-600 dark:text-emerald-400" />
              ) : status === "receiving" ? (
                <Radio size={32} className="text-slate-900 dark:text-white animate-pulse" />
              ) : (
                <Loader2 size={30} className="animate-spin text-slate-900 dark:text-white" />
              )}
            </div>

            <div>
              <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full glass-clear border border-slate-300 dark:border-white/15 text-[10px] font-bold uppercase tracking-wider mb-2">
                <ShieldCheck size={11} /> Direct WebRTC P2P Beam
              </span>
              <h1 className="text-lg font-extrabold break-all">
                {meta?.fileName || "Connecting to sender..."}
              </h1>
              {meta && (
                <p className="text-xs font-mono text-slate-600 dark:text-gray-400 mt-1">
                  {formatSize(receivedBytes)} / {formatSize(meta.fileSize)}
                  {status === "receiving" && speedMBps > 0 ? ` • ${speedMBps} MB/s` : ""}
                </p>
              )}
            </div>

            <div className="w-full space-y-2">
              <div className="w-full bg-slate-300/60 dark:bg-white/10 rounded-full h-2.5 overflow-hidden border border-slate-300/60 dark:border-white/15">
                <div
                  className="bg-slate-900 dark:bg-white h-full transition-all duration-150 rounded-full"
                  style={{ width: `${Math.max(4, progress)}%` }}
                />
              </div>
              <p className="text-xs font-mono text-slate-600 dark:text-gray-400">
                {status === "connecting" && "Establishing encrypted peer-to-peer tunnel..."}
                {status === "receiving" && `${progress}% streamed directly (zero server storage)`}
                {status === "completed" && "100% Complete — Download started!"}
              </p>
            </div>

            {status === "completed" && downloadUrl && meta && (
              <button
                onClick={() => triggerBrowserDownload(downloadUrl, meta.fileName)}
                className="w-full py-2.5 rounded-xl bg-slate-900 text-white dark:bg-white dark:text-black font-bold text-xs flex items-center justify-center gap-2 hover:opacity-90"
              >
                <Download size={14} /> Download Again
              </button>
            )}
          </>
        )}
      </div>
    </div>
  );
}
