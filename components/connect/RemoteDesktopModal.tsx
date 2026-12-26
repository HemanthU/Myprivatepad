"use client";

import React, { useEffect, useRef, useState } from "react";
import {
  addDoc,
  collection,
  doc,
  getDoc,
  onSnapshot,
  updateDoc,
} from "firebase/firestore";
import { db } from "@/lib/firebase";
import { DROP_ICE_SERVERS } from "@/lib/fileUtils";
import { keyboardCodeToVk, RemoteControlEvent } from "@/lib/remoteControl";
import { useToast } from "@/hooks/useToast";
import {
  Clipboard,
  Loader2,
  Maximize2,
  Monitor,
  MousePointer2,
  Send,
  Volume2,
  VolumeX,
  X,
} from "lucide-react";

interface RemoteDesktopModalProps {
  open: boolean;
  dropCode: string;
  title?: string;
  onClose: () => void;
  onRemoteClipboardReceived?: (text: string) => void;
}

export default function RemoteDesktopModal({
  open,
  dropCode,
  title,
  onClose,
  onRemoteClipboardReceived,
}: RemoteDesktopModalProps) {
  const { toast } = useToast();
  const videoRef = useRef<HTMLVideoElement>(null);
  const containerRef = useRef<HTMLDivElement>(null);
  const reliableDcRef = useRef<RTCDataChannel | null>(null);
  const cursorDcRef = useRef<RTCDataChannel | null>(null);
  const pendingMoveRef = useRef<{ x: number; y: number } | null>(null);
  const rafRef = useRef<number>(0);

  const [status, setStatus] = useState<"connecting" | "connected" | "error">("connecting");
  const [streamPaused, setStreamPaused] = useState(false);
  const [controlEnabled, setControlEnabled] = useState(true);
  const [audioMuted, setAudioMuted] = useState(false);
  const [clipDraft, setClipDraft] = useState("");
  const [lastSyncedClip, setLastSyncedClip] = useState<string | null>(null);

  useEffect(() => {
    if (!open || !dropCode) return;

    let pc: RTCPeerConnection | null = null;
    let unsubSender: (() => void) | null = null;
    let cancelled = false;
    const remoteStream = new MediaStream();

    const start = async () => {
      try {
        setStatus("connecting");
        const dropDocId = `beam_${dropCode}`;
        const snap = await getDoc(doc(db, "files", dropDocId));
        const data = snap.data();
        if (!data?.offer || cancelled) {
          setStatus("error");
          return;
        }

        pc = new RTCPeerConnection(DROP_ICE_SERVERS);

        pc.ontrack = (ev) => {
          ev.streams[0]?.getTracks().forEach((t) => remoteStream.addTrack(t));
          if (!ev.streams[0]) remoteStream.addTrack(ev.track);
          if (videoRef.current) {
            videoRef.current.srcObject = remoteStream;
            videoRef.current.play().catch(() => {});
          }
          setStatus("connected");
        };

        pc.ondatachannel = (ev) => {
          const ch = ev.channel;
          if (ch.label === "remote-control-cursor") {
            cursorDcRef.current = ch;
          } else if (ch.label === "remote-control-reliable") {
            reliableDcRef.current = ch;
            ch.onmessage = (msgEv) => {
              try {
                const parsed = JSON.parse(String(msgEv.data)) as RemoteControlEvent;
                if (parsed.type === "clipboard_copied" && parsed.text) {
                  setLastSyncedClip(parsed.text);
                  onRemoteClipboardReceived?.(parsed.text);
                } else if (parsed.type === "stream_paused") {
                  setStreamPaused(parsed.paused);
                }
              } catch {}
            };
          }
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
        if (!cancelled) setStatus("error");
      }
    };

    start();

    return () => {
      cancelled = true;
      if (rafRef.current) cancelAnimationFrame(rafRef.current);
      if (unsubSender) unsubSender();
      reliableDcRef.current?.close();
      cursorDcRef.current?.close();
      pc?.close();
    };
  }, [open, dropCode, onRemoteClipboardReceived]);

  const sendReliable = (ev: RemoteControlEvent) => {
    const ch = reliableDcRef.current;
    if (ch && ch.readyState === "open") {
      ch.send(JSON.stringify(ev));
    }
  };

  const sendCursor = (ev: RemoteControlEvent) => {
    const ch = cursorDcRef.current || reliableDcRef.current;
    if (ch && ch.readyState === "open") {
      ch.send(JSON.stringify(ev));
    }
  };

  const getNormalizedCoords = (e: React.MouseEvent<HTMLDivElement>) => {
    const rect = e.currentTarget.getBoundingClientRect();
    const x = Math.max(0, Math.min(1, (e.clientX - rect.left) / rect.width));
    const y = Math.max(0, Math.min(1, (e.clientY - rect.top) / rect.height));
    return { x, y };
  };

  const handleMouseMove = (e: React.MouseEvent<HTMLDivElement>) => {
    if (!controlEnabled || status !== "connected") return;
    pendingMoveRef.current = getNormalizedCoords(e);
    if (!rafRef.current) {
      rafRef.current = requestAnimationFrame(() => {
        rafRef.current = 0;
        if (pendingMoveRef.current) {
          sendCursor({ type: "mousemove", ...pendingMoveRef.current });
          pendingMoveRef.current = null;
        }
      });
    }
  };

  const handleKeyDown = (e: React.KeyboardEvent<HTMLDivElement>) => {
    if (!controlEnabled || status !== "connected") return;
    if ((e.target as HTMLElement)?.tagName === "INPUT") return;
    e.preventDefault();
    const vk = keyboardCodeToVk(e.code);
    sendReliable({ type: "keydown", vk, code: e.code, key: e.key });
  };

  const handleKeyUp = (e: React.KeyboardEvent<HTMLDivElement>) => {
    if (!controlEnabled || status !== "connected") return;
    if ((e.target as HTMLElement)?.tagName === "INPUT") return;
    e.preventDefault();
    const vk = keyboardCodeToVk(e.code);
    sendReliable({ type: "keyup", vk, code: e.code, key: e.key });
  };

  const sendClipboardToHost = (e: React.FormEvent) => {
    e.preventDefault();
    if (!clipDraft.trim()) return;
    sendReliable({ type: "set_clipboard", text: clipDraft.trim() });
    toast("Sent to remote clipboard!", "success");
    setClipDraft("");
  };

  if (!open) return null;

  return (
    <div
      ref={containerRef}
      tabIndex={0}
      onKeyDown={handleKeyDown}
      onKeyUp={handleKeyUp}
      onBlur={() => sendReliable({ type: "release_modifiers" })}
      className="fixed inset-0 z-50 bg-zinc-950/95 backdrop-blur-xl flex flex-col outline-none"
    >
      {/* Top AnyDesk Control Bar */}
      <div className="px-4 py-2.5 border-b border-white/12 bg-zinc-900/90 flex flex-wrap items-center justify-between gap-2 text-white">
        <div className="flex items-center gap-2.5">
          <div className="p-2 rounded-xl bg-emerald-500/15 text-emerald-400 border border-emerald-500/30">
            <Monitor size={16} />
          </div>
          <div>
            <p className="text-xs font-extrabold flex items-center gap-2">
              {title || "Remote Desktop"}
              <span className="px-2 py-0.5 rounded-full bg-white/10 font-mono text-[10px]">
                CODE: {dropCode}
              </span>
            </p>
            <p className="text-[10px] font-mono text-zinc-400">
              {status === "connecting"
                ? "Connecting WebRTC stream..."
                : status === "connected"
                ? controlEnabled
                  ? "Connected • Remote Mouse & Keyboard Active"
                  : "Connected • View Only"
                : "Session unavailable or host disconnected"}
            </p>
          </div>
        </div>

        <div className="flex items-center gap-1.5">
          <button
            onClick={() => {
              sendReliable({ type: "keydown", vk: 0x11, code: "ControlLeft", key: "Control" });
              sendReliable({ type: "keydown", vk: 0x43, code: "KeyC", key: "c" });
              sendReliable({ type: "keyup", vk: 0x43, code: "KeyC", key: "c" });
              sendReliable({ type: "keyup", vk: 0x11, code: "ControlLeft", key: "Control" });
              toast("Triggered Ctrl+C on remote — copied text will appear in chat!", "info");
            }}
            className="px-2.5 py-1.5 rounded-xl bg-white/10 hover:bg-white/15 border border-white/15 text-xs font-bold flex items-center gap-1.5"
            title="Copy selected text on controlled device into chat"
          >
            <Clipboard size={13} /> Copy to Chat
          </button>

          <button
            onClick={() => setControlEnabled((v) => !v)}
            className={`px-3 py-1.5 rounded-xl text-xs font-bold flex items-center gap-1.5 border transition ${
              controlEnabled
                ? "bg-emerald-500 text-white border-emerald-400"
                : "bg-white/10 text-zinc-300 border-white/15"
            }`}
          >
            <MousePointer2 size={13} />
            {controlEnabled ? "Control ON" : "View Only"}
          </button>

          <button
            onClick={() => setAudioMuted((v) => !v)}
            className="p-2 rounded-xl bg-white/10 hover:bg-white/15 border border-white/15"
            title={audioMuted ? "Unmute Audio" : "Mute Audio"}
          >
            {audioMuted ? <VolumeX size={15} /> : <Volume2 size={15} />}
          </button>

          <button
            onClick={() => containerRef.current?.requestFullscreen?.().catch(() => {})}
            className="p-2 rounded-xl bg-white/10 hover:bg-white/15 border border-white/15"
            title="Fullscreen"
          >
            <Maximize2 size={15} />
          </button>

          <button
            onClick={onClose}
            className="p-2 rounded-xl bg-red-500/20 hover:bg-red-500/35 text-red-400 border border-red-500/30"
            title="Disconnect"
          >
            <X size={15} />
          </button>
        </div>
      </div>

      {/* Live Remote Screen Canvas */}
      <div className="flex-1 relative flex items-center justify-center overflow-hidden bg-black p-2">
        {status === "connecting" && (
          <div className="absolute inset-0 flex flex-col items-center justify-center gap-2 text-white z-10">
            <Loader2 size={28} className="animate-spin text-emerald-400" />
            <p className="text-xs font-bold">Establishing P2P Remote Session...</p>
          </div>
        )}
        {status === "error" && (
          <div className="absolute inset-0 flex flex-col items-center justify-center gap-2 text-white z-10">
            <p className="text-sm font-bold text-red-400">Unable to connect to Remote Session</p>
            <p className="text-xs text-zinc-400">Ask the host to start Remote Screen Share again.</p>
          </div>
        )}
        {status === "connected" && streamPaused && (
          <div className="absolute inset-0 flex flex-col items-center justify-center gap-2 bg-black/70 backdrop-blur-md text-white z-10">
            <p className="text-sm font-extrabold text-amber-400">Stream Paused by Host</p>
            <p className="text-xs text-zinc-300">Waiting for host to resume screen share...</p>
          </div>
        )}

        <div
          className={`relative max-w-full max-h-full flex items-center justify-center ${
            controlEnabled ? "cursor-crosshair" : "cursor-default"
          }`}
          onMouseMove={handleMouseMove}
          onMouseDown={(e) => {
            if (!controlEnabled || status !== "connected") return;
            e.preventDefault();
            containerRef.current?.focus();
            sendReliable({ type: "mousedown", ...getNormalizedCoords(e), button: e.button });
          }}
          onMouseUp={(e) => {
            if (!controlEnabled || status !== "connected") return;
            e.preventDefault();
            sendReliable({ type: "mouseup", ...getNormalizedCoords(e), button: e.button });
          }}
          onContextMenu={(e) => e.preventDefault()}
          onWheel={(e) => {
            if (!controlEnabled || status !== "connected") return;
            sendReliable({ type: "wheel", deltaY: e.deltaY });
          }}
        >
          <video
            ref={videoRef}
            autoPlay
            playsInline
            muted={audioMuted}
            className="max-h-[calc(100vh-120px)] max-w-full rounded-xl shadow-2xl select-none pointer-events-none"
          />
        </div>
      </div>

      {/* Bottom Clipboard Sync Bar */}
      <div className="px-4 py-2.5 border-t border-white/12 bg-zinc-900/95 flex flex-wrap items-center justify-between gap-3 text-white">
        <div className="flex items-center gap-2 min-w-0 flex-1">
          <Clipboard size={14} className="text-emerald-400 shrink-0" />
          <span className="text-[11px] text-zinc-400 truncate">
            {lastSyncedClip
              ? `Synced from remote: "${lastSyncedClip}"`
              : "Anything copied on controlled device appears in chat & here automatically"}
          </span>
        </div>
        <form onSubmit={sendClipboardToHost} className="flex items-center gap-1.5">
          <input
            value={clipDraft}
            onChange={(e) => setClipDraft(e.target.value)}
            placeholder="Send text to remote clipboard..."
            className="px-3 py-1.5 rounded-xl bg-white/10 border border-white/15 text-xs outline-none w-56"
          />
          <button
            type="submit"
            className="px-3 py-1.5 rounded-xl bg-emerald-500 hover:bg-emerald-600 text-white text-xs font-bold flex items-center gap-1"
          >
            <Send size={12} /> Paste
          </button>
        </form>
      </div>
    </div>
  );
}
