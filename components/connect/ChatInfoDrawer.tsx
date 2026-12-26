"use client";

import React, { useMemo, useState } from "react";
import { formatSize } from "@/lib/fileUtils";
import { formatDistanceToNow } from "date-fns";
import {
  Bell,
  BellOff,
  Clock,
  Download,
  ExternalLink,
  FileText,
  Image as ImageIcon,
  Laptop,
  Link2,
  Palette,
  Pin,
  Star,
  Trash2,
  Users,
  X,
} from "lucide-react";

export interface DrawerMessageItem {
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
  starredBy?: string[];
  deleted?: boolean;
}

interface ChatInfoDrawerProps {
  open: boolean;
  onClose: () => void;
  thread: { kind: "device" | "room"; id: string; name: string };
  isOnline?: boolean;
  localDeviceId: string;
  messages: DrawerMessageItem[];
  downloadedDrops: Record<string, string>;
  isMuted: boolean;
  isPinned: boolean;
  disappearingSeconds: number;
  onToggleMute: () => void;
  onTogglePin: () => void;
  onChangeDisappearing: (seconds: number) => void;
  onOpenTheme: () => void;
  onClearLocalChat: () => void;
  onRemoveThread: () => void;
  onJumpToMessage: (msgId: string) => void;
  onOpenDrop: (code: string) => void;
}

export default function ChatInfoDrawer({
  open,
  onClose,
  thread,
  isOnline,
  localDeviceId,
  messages,
  downloadedDrops,
  isMuted,
  isPinned,
  disappearingSeconds,
  onToggleMute,
  onTogglePin,
  onChangeDisappearing,
  onOpenTheme,
  onClearLocalChat,
  onRemoveThread,
  onJumpToMessage,
  onOpenDrop,
}: ChatInfoDrawerProps) {
  const [tab, setTab] = useState<"media" | "files" | "links" | "starred">("media");

  const activeMessages = useMemo(
    () => messages.filter((m) => !m.deleted),
    [messages]
  );

  const mediaItems = useMemo(
    () =>
      activeMessages.filter(
        (m) =>
          (m.type === "image" && m.mediaUrl) ||
          (m.type === "drop" &&
            (m.fileType?.startsWith("image/") ||
              m.thumbUrl ||
              /\.(png|jpe?g|gif|webp|bmp|svg|avif)$/i.test(m.fileName || "")))
      ),
    [activeMessages]
  );

  const fileItems = useMemo(
    () =>
      activeMessages.filter(
        (m) =>
          m.type === "drop" &&
          !m.fileType?.startsWith("image/") &&
          !m.thumbUrl &&
          !/\.(png|jpe?g|gif|webp|bmp|svg|avif)$/i.test(m.fileName || "")
      ),
    [activeMessages]
  );

  const linkItems = useMemo(() => {
    const out: { msgId: string; url: string; createdAt: string }[] = [];
    const regex = /https?:\/\/[^\s]+/gi;
    activeMessages.forEach((m) => {
      if (m.type === "text" && m.text) {
        const matches = m.text.match(regex);
        if (matches) {
          matches.forEach((u) => out.push({ msgId: m.id, url: u, createdAt: m.createdAt }));
        }
      }
    });
    return out.reverse();
  }, [activeMessages]);

  const starredItems = useMemo(
    () => activeMessages.filter((m) => m.starredBy?.includes(localDeviceId)),
    [activeMessages, localDeviceId]
  );

  if (!open) return null;

  return (
    <aside className="w-full sm:w-80 border-l border-slate-900/10 dark:border-white/12 bg-white/85 dark:bg-zinc-950/85 backdrop-blur-2xl backdrop-saturate-150 flex flex-col shrink-0 h-full z-20 shadow-2xl">
      <div className="px-4 py-3 border-b border-slate-900/10 dark:border-white/10 flex items-center justify-between">
        <span className="text-xs font-extrabold uppercase tracking-wider">
          {thread.kind === "device" ? "Device Info" : "Room Info"}
        </span>
        <button
          onClick={onClose}
          className="p-1.5 rounded-full glass-clear hover:glass-frosted border border-white/15"
        >
          <X size={14} />
        </button>
      </div>

      <div className="flex-1 overflow-y-auto p-4 space-y-5">
        {/* Profile Header */}
        <div className="flex flex-col items-center text-center gap-2">
          <div className="w-16 h-16 rounded-3xl glass-clear border border-slate-300/70 dark:border-white/20 flex items-center justify-center relative">
            {thread.kind === "device" ? <Laptop size={28} /> : <Users size={28} />}
            {thread.kind === "device" && (
              <span
                className={`absolute -bottom-1 -right-1 w-3.5 h-3.5 rounded-full border-2 border-background ${
                  isOnline ? "bg-emerald-500" : "bg-slate-400"
                }`}
              />
            )}
          </div>
          <div>
            <h3 className="text-sm font-extrabold">{thread.name}</h3>
            <p className="text-[11px] font-mono text-slate-500 dark:text-gray-400">
              {thread.kind === "device"
                ? isOnline
                  ? "Online • E2E P2P Ready"
                  : "Offline"
                : `Room Code: #${thread.id}`}
            </p>
          </div>
        </div>

        {/* Quick Actions */}
        <div className="grid grid-cols-3 gap-2">
          <button
            onClick={onOpenTheme}
            className="p-2.5 rounded-2xl glass-clear hover:glass-frosted border border-slate-300/60 dark:border-white/15 flex flex-col items-center gap-1 text-[10px] font-bold"
          >
            <Palette size={15} />
            Theme
          </button>
          <button
            onClick={onToggleMute}
            className={`p-2.5 rounded-2xl border flex flex-col items-center gap-1 text-[10px] font-bold ${
              isMuted
                ? "bg-amber-500/15 border-amber-500/40 text-amber-500"
                : "glass-clear hover:glass-frosted border-slate-300/60 dark:border-white/15"
            }`}
          >
            {isMuted ? <BellOff size={15} /> : <Bell size={15} />}
            {isMuted ? "Muted" : "Mute"}
          </button>
          <button
            onClick={onTogglePin}
            className={`p-2.5 rounded-2xl border flex flex-col items-center gap-1 text-[10px] font-bold ${
              isPinned
                ? "bg-emerald-500/15 border-emerald-500/40 text-emerald-500"
                : "glass-clear hover:glass-frosted border-slate-300/60 dark:border-white/15"
            }`}
          >
            <Pin size={15} />
            {isPinned ? "Pinned" : "Pin"}
          </button>
        </div>

        {/* Disappearing Messages */}
        <div className="p-3 rounded-2xl glass-clear border border-slate-300/60 dark:border-white/15 space-y-2">
          <div className="flex items-center gap-2 text-xs font-bold">
            <Clock size={14} className="text-emerald-500" />
            <span>Disappearing Messages</span>
          </div>
          <div className="grid grid-cols-4 gap-1.5">
            {[
              { label: "Off", val: 0 },
              { label: "10m", val: 600 },
              { label: "1h", val: 3600 },
              { label: "24h", val: 86400 },
            ].map((opt) => (
              <button
                key={opt.val}
                onClick={() => onChangeDisappearing(opt.val)}
                className={`py-1.5 rounded-xl text-[11px] font-bold border transition ${
                  disappearingSeconds === opt.val
                    ? "bg-emerald-500 text-white border-emerald-500"
                    : "glass-clear border-white/15 hover:glass-frosted"
                }`}
              >
                {opt.label}
              </button>
            ))}
          </div>
        </div>

        {/* Shared Media / Files / Links / Starred Tabs */}
        <div className="space-y-2.5">
          <div className="grid grid-cols-4 gap-1 p-1 rounded-2xl glass-clear border border-slate-300/50 dark:border-white/10">
            {(
              [
                { id: "media", label: "Media", icon: ImageIcon },
                { id: "files", label: "Files", icon: FileText },
                { id: "links", label: "Links", icon: Link2 },
                { id: "starred", label: "Starred", icon: Star },
              ] as const
            ).map((t) => {
              const Icon = t.icon;
              return (
                <button
                  key={t.id}
                  onClick={() => setTab(t.id)}
                  className={`py-1.5 rounded-xl text-[10px] font-bold flex flex-col items-center gap-0.5 transition ${
                    tab === t.id
                      ? "bg-slate-900 text-white dark:bg-white dark:text-black"
                      : "text-slate-500 dark:text-gray-400 hover:text-foreground"
                  }`}
                >
                  <Icon size={12} />
                  {t.label}
                </button>
              );
            })}
          </div>

          {tab === "media" && (
            <div className="grid grid-cols-3 gap-1.5">
              {mediaItems.length === 0 ? (
                <p className="col-span-3 text-center py-4 text-[11px] text-slate-500 dark:text-gray-400">
                  No images yet
                </p>
              ) : (
                mediaItems.map((m) => {
                  const src = m.mediaUrl || (m.dropCode ? downloadedDrops[m.dropCode] : undefined) || m.thumbUrl;
                  return (
                    <button
                      key={m.id}
                      onClick={() => {
                        onJumpToMessage(m.id);
                      }}
                      className="aspect-square rounded-xl overflow-hidden border border-white/15 bg-black/30 relative"
                    >
                      {src && (
                        <img
                          src={src}
                          alt={m.fileName || "Media"}
                          className={`w-full h-full object-cover ${
                            m.mediaUrl || (m.dropCode && downloadedDrops[m.dropCode]) ? "" : "blur-sm"
                          }`}
                        />
                      )}
                    </button>
                  );
                })
              )}
            </div>
          )}

          {tab === "files" && (
            <div className="space-y-1.5">
              {fileItems.length === 0 ? (
                <p className="text-center py-4 text-[11px] text-slate-500 dark:text-gray-400">
                  No files shared yet
                </p>
              ) : (
                fileItems.map((m) => (
                  <button
                    key={m.id}
                    onClick={() => m.dropCode && onOpenDrop(m.dropCode)}
                    className="w-full p-2.5 rounded-xl glass-clear hover:glass-frosted border border-white/10 flex items-center justify-between gap-2 text-left"
                  >
                    <div className="min-w-0">
                      <p className="text-xs font-bold truncate">{m.fileName}</p>
                      <p className="text-[10px] font-mono text-slate-400">
                        {m.fileSize ? formatSize(m.fileSize) : ""} • {m.dropCode}
                      </p>
                    </div>
                    <Download size={13} className="shrink-0 text-emerald-500" />
                  </button>
                ))
              )}
            </div>
          )}

          {tab === "links" && (
            <div className="space-y-1.5">
              {linkItems.length === 0 ? (
                <p className="text-center py-4 text-[11px] text-slate-500 dark:text-gray-400">
                  No links shared yet
                </p>
              ) : (
                linkItems.map((item, idx) => (
                  <a
                    key={`${item.msgId}-${idx}`}
                    href={item.url}
                    target="_blank"
                    rel="noreferrer"
                    className="p-2.5 rounded-xl glass-clear hover:glass-frosted border border-white/10 flex items-center justify-between gap-2 text-left"
                  >
                    <span className="text-[11px] text-emerald-500 truncate underline">{item.url}</span>
                    <ExternalLink size={12} className="shrink-0 opacity-60" />
                  </a>
                ))
              )}
            </div>
          )}

          {tab === "starred" && (
            <div className="space-y-1.5">
              {starredItems.length === 0 ? (
                <p className="text-center py-4 text-[11px] text-slate-500 dark:text-gray-400">
                  No starred messages
                </p>
              ) : (
                starredItems.map((m) => (
                  <button
                    key={m.id}
                    onClick={() => onJumpToMessage(m.id)}
                    className="w-full p-2.5 rounded-xl glass-clear hover:glass-frosted border border-white/10 text-left space-y-0.5"
                  >
                    <div className="flex items-center justify-between text-[10px] font-mono text-slate-400">
                      <span>{m.senderName}</span>
                      <span>{formatDistanceToNow(new Date(m.createdAt), { addSuffix: true })}</span>
                    </div>
                    <p className="text-xs truncate">{m.text || m.fileName || "Media"}</p>
                  </button>
                ))
              )}
            </div>
          )}
        </div>

        {/* Danger Actions */}
        <div className="pt-2 border-t border-slate-300/40 dark:border-white/10 space-y-2">
          <button
            onClick={onClearLocalChat}
            className="w-full py-2 px-3 rounded-xl glass-clear hover:bg-amber-500/10 border border-slate-300/60 dark:border-white/15 text-xs font-bold flex items-center justify-center gap-2"
          >
            <Trash2 size={13} /> Clear Chat (Local)
          </button>
          <button
            onClick={onRemoveThread}
            className="w-full py-2 px-3 rounded-xl bg-red-500/10 hover:bg-red-500/20 border border-red-500/30 text-red-500 text-xs font-bold flex items-center justify-center gap-2"
          >
            <Trash2 size={13} /> {thread.kind === "device" ? "Unpair Device" : "Leave Room"}
          </button>
        </div>
      </div>
    </aside>
  );
}
