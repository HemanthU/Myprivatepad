"use client";

import React, { useEffect, useRef, useState } from "react";
import { doc, getDoc, setDoc, onSnapshot, collection, deleteDoc } from "firebase/firestore";
import { db } from "@/lib/firebase";
import { QRCodeSVG } from "qrcode.react";
import {
  PairedDevice,
  getPairedDevices,
  savePairedDevices,
  upsertPairedDevice,
  isDeviceOnline,
  saveLocalDeviceName,
} from "@/lib/dropDevices";
import { hashPasscode } from "@/lib/fileUtils";
import { useToast } from "@/hooks/useToast";
import {
  Laptop,
  Star,
  Trash,
  Send,
  Plus,
  Users,
  Lock,
  Clock,
  Pencil,
  Check,
  X,
  QrCode,
  LogOut,
} from "lucide-react";

interface DropNetworkPanelProps {
  mode: "devices" | "rooms";
  localDevice: { deviceId: string; deviceName: string };
  onDeviceNameChange: (name: string) => void;
  onSendToDevice: (targetDeviceId: string, targetDeviceName: string, file: File) => void;
  initialPairCode?: string | null;
  initialRoomCode?: string | null;
  onOpenScanner?: () => void;
}

export default function DropNetworkPanel({
  mode,
  localDevice,
  onDeviceNameChange,
  onSendToDevice,
  initialPairCode,
  initialRoomCode,
  onOpenScanner,
}: DropNetworkPanelProps) {
  const { toast } = useToast();

  // Local device rename
  const [editingName, setEditingName] = useState(false);
  const [nameInput, setNameInput] = useState(localDevice.deviceName);

  // Paired devices + live online status map
  const [pairedDevices, setPairedDevices] = useState<PairedDevice[]>([]);
  const [onlineMap, setOnlineMap] = useState<Record<string, boolean>>({});
  const [pairCode, setPairCode] = useState<string | null>(null);
  const [joinPairInput, setJoinPairInput] = useState("");
  const targetSendRef = useRef<{ id: string; name: string } | null>(null);
  const sendFileInputRef = useRef<HTMLInputElement>(null);

  // Drop Rooms state
  const [roomInput, setRoomInput] = useState("");
  const [roomPasswordInput, setRoomPasswordInput] = useState("");
  const [roomExpiry, setRoomExpiry] = useState<"15m" | "1h" | "24h">("1h");
  const [activeRoom, setActiveRoom] = useState<{
    code: string;
    expiresAt: string;
    hasPassword: boolean;
  } | null>(null);
  const [roomMembers, setRoomMembers] = useState<
    { deviceId: string; deviceName: string; lastSeen: string }[]
  >([]);
  const [showRoomQr, setShowRoomQr] = useState(false);

  useEffect(() => {
    setPairedDevices(getPairedDevices());
  }, []);

  useEffect(() => {
    setNameInput(localDevice.deviceName);
  }, [localDevice.deviceName]);

  // Auto-join pair code from URL (?pair=...)
  useEffect(() => {
    if (initialPairCode && mode === "devices") {
      setJoinPairInput(initialPairCode.toUpperCase());
      handleJoinPair(initialPairCode.toUpperCase());
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [initialPairCode]);

  // Auto-fill room code from URL (?room=...)
  useEffect(() => {
    if (initialRoomCode && mode === "rooms" && !activeRoom) {
      setRoomInput(initialRoomCode.toUpperCase());
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [initialRoomCode, mode]);

  // Listen to online status of all paired devices
  useEffect(() => {
    if (pairedDevices.length === 0) return;
    const unsubs = pairedDevices.map((d) =>
      onSnapshot(doc(db, "padSettings", `drop_device_${d.deviceId}`), (snap) => {
        const data = snap.data();
        const online = isDeviceOnline(data?.lastSeen);
        setOnlineMap((prev) => ({ ...prev, [d.deviceId]: online }));
      })
    );
    return () => unsubs.forEach((u) => u());
  }, [pairedDevices]);

  // Listen for pairing completion when hosting a pair code
  useEffect(() => {
    if (!pairCode) return;
    const unsub = onSnapshot(doc(db, "padSettings", `drop_pair_${pairCode}`), (snap) => {
      const data = snap.data();
      if (data?.responderId && data.responderId !== localDevice.deviceId) {
        const updated = upsertPairedDevice({
          deviceId: data.responderId,
          deviceName: data.responderName || "Paired Device",
          pairedAt: new Date().toISOString(),
        });
        setPairedDevices(updated);
        setPairCode(null);
        toast(`Paired with "${data.responderName || "Device"}"!`, "success");
      }
    });
    return () => unsub();
  }, [pairCode, localDevice.deviceId, toast]);

  // Room heartbeat + member listener
  useEffect(() => {
    if (!activeRoom) return;
    const memberRef = doc(
      db,
      "files",
      `drop_room_${activeRoom.code}`,
      "members",
      localDevice.deviceId
    );
    const beat = () => {
      setDoc(memberRef, {
        deviceId: localDevice.deviceId,
        deviceName: localDevice.deviceName,
        lastSeen: new Date().toISOString(),
      }).catch(() => {});
    };
    beat();
    const interval = setInterval(beat, 15000);

    const unsubMembers = onSnapshot(
      collection(db, "files", `drop_room_${activeRoom.code}`, "members"),
      (snap) => {
        const list = snap.docs
          .map((d) => d.data() as { deviceId: string; deviceName: string; lastSeen: string })
          .filter((m) => m.deviceId !== localDevice.deviceId && isDeviceOnline(m.lastSeen));
        setRoomMembers(list);
      }
    );

    return () => {
      clearInterval(interval);
      unsubMembers();
      deleteDoc(memberRef).catch(() => {});
    };
  }, [activeRoom, localDevice.deviceId, localDevice.deviceName]);

  const handleCreatePairCode = async () => {
    const chars = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
    let code = "";
    for (let i = 0; i < 6; i++) code += chars[Math.floor(Math.random() * chars.length)];
    await setDoc(doc(db, "padSettings", `drop_pair_${code}`), {
      initiatorId: localDevice.deviceId,
      initiatorName: localDevice.deviceName,
      createdAt: new Date().toISOString(),
    });
    setPairCode(code);
    toast(`Pair code "${code}" ready!`, "info");
  };

  const handleJoinPair = async (codeOverride?: string) => {
    const cleaned = (codeOverride ?? joinPairInput).trim().toUpperCase();
    if (!cleaned) return;
    const pairRef = doc(db, "padSettings", `drop_pair_${cleaned}`);
    const snap = await getDoc(pairRef);
    if (!snap.exists()) {
      toast("Pair code not found or expired.", "error");
      return;
    }
    const data = snap.data();
    if (data.initiatorId === localDevice.deviceId) {
      toast("Cannot pair a device with itself.", "error");
      return;
    }
    await setDoc(
      pairRef,
      {
        responderId: localDevice.deviceId,
        responderName: localDevice.deviceName,
      },
      { merge: true }
    );
    const updated = upsertPairedDevice({
      deviceId: data.initiatorId,
      deviceName: data.initiatorName || "Paired Device",
      pairedAt: new Date().toISOString(),
    });
    setPairedDevices(updated);
    setJoinPairInput("");
    toast(`Paired with "${data.initiatorName || "Device"}"!`, "success");
  };

  const toggleFavorite = (deviceId: string) => {
    const next = pairedDevices.map((d) =>
      d.deviceId === deviceId ? { ...d, favorite: !d.favorite } : d
    );
    savePairedDevices(next);
    setPairedDevices(next);
  };

  const removePaired = (deviceId: string) => {
    const next = pairedDevices.filter((d) => d.deviceId !== deviceId);
    savePairedDevices(next);
    setPairedDevices(next);
  };

  const handleJoinOrCreateRoom = async (e: React.FormEvent) => {
    e.preventDefault();
    const cleaned = roomInput.trim().toUpperCase().replace(/[^A-Z0-9]/g, "").slice(0, 10);
    if (!cleaned) return;

    const roomRef = doc(db, "files", `drop_room_${cleaned}`);
    const snap = await getDoc(roomRef);

    if (snap.exists()) {
      const data = snap.data();
      if (data.expiresAt && Date.now() > new Date(data.expiresAt).getTime()) {
        // Expired room — recreate cleanly
      } else {
        if (data.passwordHash) {
          if (!roomPasswordInput.trim()) {
            toast("This room requires a password.", "error");
            return;
          }
          const enteredHash = await hashPasscode(roomPasswordInput.trim());
          if (enteredHash !== data.passwordHash) {
            toast("Incorrect room password.", "error");
            return;
          }
        }
        setActiveRoom({
          code: cleaned,
          expiresAt: data.expiresAt,
          hasPassword: !!data.passwordHash,
        });
        return;
      }
    }

    const expiryMs =
      roomExpiry === "15m"
        ? 15 * 60 * 1000
        : roomExpiry === "1h"
          ? 60 * 60 * 1000
          : 24 * 60 * 60 * 1000;
    const expiresAt = new Date(Date.now() + expiryMs).toISOString();
    const passwordHash = roomPasswordInput.trim()
      ? await hashPasscode(roomPasswordInput.trim())
      : null;

    await setDoc(roomRef, {
      padId: "__drop_room__",
      roomCode: cleaned,
      passwordHash,
      expiresAt,
      createdAt: new Date().toISOString(),
    });
    setActiveRoom({ code: cleaned, expiresAt, hasPassword: !!passwordHash });
    toast(`Joined Drop Room "${cleaned}"!`, "success");
  };

  const triggerSendTo = (id: string, name: string) => {
    targetSendRef.current = { id, name };
    sendFileInputRef.current?.click();
  };

  const sortedDevices = [...pairedDevices].sort((a, b) => {
    if (Boolean(a.favorite) !== Boolean(b.favorite)) return a.favorite ? -1 : 1;
    const aOn = onlineMap[a.deviceId] ? 1 : 0;
    const bOn = onlineMap[b.deviceId] ? 1 : 0;
    return bOn - aOn;
  });

  const pairUrl =
    typeof window !== "undefined" && pairCode ? `${window.location.origin}/drop?pair=${pairCode}` : "";
  const roomUrl =
    typeof window !== "undefined" && activeRoom
      ? `${window.location.origin}/drop?room=${activeRoom.code}`
      : "";

  return (
    <div className="w-full flex flex-col gap-3.5 text-left">
      <input
        ref={sendFileInputRef}
        type="file"
        className="hidden"
        onChange={(e) => {
          const f = e.target.files?.[0];
          const target = targetSendRef.current;
          if (f && target) {
            onSendToDevice(target.id, target.name, f);
          }
          e.target.value = "";
        }}
      />

      {/* Local Device Identity Bar */}
      <div className="w-full flex items-center justify-between gap-2 px-3.5 py-2.5 rounded-2xl glass-clear border border-slate-300/70 dark:border-white/15">
        <div className="flex items-center gap-2 min-w-0 flex-1">
          <Laptop size={15} className="text-emerald-500 shrink-0" />
          {editingName ? (
            <input
              autoFocus
              value={nameInput}
              onChange={(e) => setNameInput(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter") {
                  const saved = saveLocalDeviceName(nameInput);
                  onDeviceNameChange(saved);
                  setEditingName(false);
                }
                if (e.key === "Escape") setEditingName(false);
              }}
              className="w-full bg-transparent border-b border-slate-400 dark:border-white/40 text-xs font-bold outline-none"
            />
          ) : (
            <span className="text-xs font-bold truncate">{localDevice.deviceName}</span>
          )}
        </div>
        {editingName ? (
          <button
            type="button"
            onClick={() => {
              const saved = saveLocalDeviceName(nameInput);
              onDeviceNameChange(saved);
              setEditingName(false);
            }}
            className="p-1 rounded-lg bg-slate-900 text-white dark:bg-white dark:text-black"
          >
            <Check size={12} />
          </button>
        ) : (
          <button
            type="button"
            onClick={() => setEditingName(true)}
            className="p-1 rounded-lg text-slate-500 hover:text-foreground"
            title="Rename This Device"
          >
            <Pencil size={12} />
          </button>
        )}
      </div>

      {mode === "devices" ? (
        <>
          {/* Pair New Device Controls */}
          {pairCode ? (
            <div className="w-full p-4 rounded-2xl glass-clear border border-slate-300/80 dark:border-white/20 flex flex-col items-center gap-2.5 text-center">
              <div className="w-full flex items-center justify-between">
                <span className="text-[11px] font-mono uppercase tracking-wider text-slate-500 dark:text-gray-400">
                  Pair Code: <strong className="text-foreground">{pairCode}</strong>
                </span>
                <button
                  type="button"
                  onClick={() => setPairCode(null)}
                  className="p-1 rounded-lg hover:bg-white/10"
                >
                  <X size={14} />
                </button>
              </div>
              <div className="p-2.5 rounded-xl bg-white">
                <QRCodeSVG value={pairUrl} size={130} bgColor="#ffffff" fgColor="#0f172a" />
              </div>
            </div>
          ) : (
            <div className="w-full flex items-center gap-2">
              <button
                type="button"
                onClick={handleCreatePairCode}
                className="px-3.5 py-2.5 rounded-2xl bg-slate-900 text-white dark:bg-white dark:text-black text-xs font-bold flex items-center gap-1.5 shrink-0"
              >
                <Plus size={14} /> Pair
              </button>
              <div className="flex-1 relative">
                <input
                  value={joinPairInput}
                  onChange={(e) => setJoinPairInput(e.target.value.toUpperCase())}
                  onKeyDown={(e) => e.key === "Enter" && handleJoinPair()}
                  placeholder="Enter Pair Code"
                  maxLength={8}
                  className="w-full px-3 py-2.5 pr-9 rounded-2xl glass-clear border border-slate-300 dark:border-white/20 text-xs font-mono uppercase outline-none"
                />
                {onOpenScanner && (
                  <button
                    type="button"
                    onClick={onOpenScanner}
                    className="absolute right-2 top-1/2 -translate-y-1/2 p-1 text-slate-500 hover:text-foreground"
                    title="Scan Pair QR"
                  >
                    <QrCode size={14} />
                  </button>
                )}
              </div>
              <button
                type="button"
                onClick={() => handleJoinPair()}
                disabled={!joinPairInput.trim()}
                className="px-3 py-2.5 rounded-2xl glass-clear border border-slate-300 dark:border-white/20 text-xs font-bold disabled:opacity-40"
              >
                Link
              </button>
            </div>
          )}

          {/* Saved Paired Devices */}
          <div className="w-full space-y-2 max-h-56 overflow-y-auto">
            {sortedDevices.length === 0 ? (
              <p className="text-xs text-center text-slate-500 dark:text-gray-400 py-4 font-mono">
                No paired devices yet
              </p>
            ) : (
              sortedDevices.map((d) => {
                const online = onlineMap[d.deviceId];
                return (
                  <div
                    key={d.deviceId}
                    className="w-full flex items-center justify-between gap-2 px-3.5 py-2.5 rounded-2xl glass-clear border border-slate-300/70 dark:border-white/15"
                  >
                    <div className="flex items-center gap-2.5 min-w-0">
                      <span
                        className={`w-2 h-2 rounded-full shrink-0 ${
                          online ? "bg-emerald-500 animate-pulse" : "bg-slate-400/60"
                        }`}
                        title={online ? "Online" : "Offline"}
                      />
                      <span className="text-xs font-bold truncate">{d.deviceName}</span>
                    </div>
                    <div className="flex items-center gap-1 shrink-0">
                      <button
                        type="button"
                        onClick={() => toggleFavorite(d.deviceId)}
                        className="p-1.5 rounded-lg hover:bg-white/10"
                        title="Favorite"
                      >
                        <Star
                          size={13}
                          className={d.favorite ? "fill-yellow-400 text-yellow-400" : "text-slate-400"}
                        />
                      </button>
                      <button
                        type="button"
                        onClick={() => triggerSendTo(d.deviceId, d.deviceName)}
                        className="px-2.5 py-1 rounded-xl bg-slate-900 text-white dark:bg-white dark:text-black text-[11px] font-bold flex items-center gap-1"
                      >
                        <Send size={11} /> Send
                      </button>
                      <button
                        type="button"
                        onClick={() => removePaired(d.deviceId)}
                        className="p-1.5 rounded-lg text-red-400 hover:bg-red-500/10"
                        title="Unpair"
                      >
                        <Trash size={12} />
                      </button>
                    </div>
                  </div>
                );
              })
            )}
          </div>
        </>
      ) : activeRoom ? (
        <div className="w-full flex flex-col gap-3">
          <div className="w-full flex items-center justify-between px-3.5 py-2.5 rounded-2xl glass-clear border border-emerald-500/30">
            <div className="flex items-center gap-2">
              <Users size={15} className="text-emerald-500" />
              <span className="text-xs font-mono font-black tracking-widest">
                ROOM: {activeRoom.code}
              </span>
              {activeRoom.hasPassword && <Lock size={11} className="text-amber-400" />}
            </div>
            <div className="flex items-center gap-1.5">
              <button
                type="button"
                onClick={() => setShowRoomQr(!showRoomQr)}
                className="p-1.5 rounded-lg glass-clear border border-white/15"
                title="Room QR"
              >
                <QrCode size={13} />
              </button>
              <button
                type="button"
                onClick={() => setActiveRoom(null)}
                className="p-1.5 rounded-lg text-red-400 hover:bg-red-500/10"
                title="Leave Room"
              >
                <LogOut size={13} />
              </button>
            </div>
          </div>

          {showRoomQr && roomUrl && (
            <div className="flex justify-center p-3 rounded-2xl bg-white">
              <QRCodeSVG value={roomUrl} size={130} bgColor="#ffffff" fgColor="#0f172a" />
            </div>
          )}

          <div className="space-y-2 max-h-48 overflow-y-auto">
            {roomMembers.length === 0 ? (
              <p className="text-xs text-center text-slate-500 dark:text-gray-400 py-4 font-mono">
                Waiting for others in {activeRoom.code}...
              </p>
            ) : (
              roomMembers.map((m) => (
                <div
                  key={m.deviceId}
                  className="w-full flex items-center justify-between px-3.5 py-2.5 rounded-2xl glass-clear border border-slate-300/70 dark:border-white/15"
                >
                  <div className="flex items-center gap-2 min-w-0">
                    <span className="w-2 h-2 rounded-full bg-emerald-500 animate-pulse shrink-0" />
                    <span className="text-xs font-bold truncate">{m.deviceName}</span>
                  </div>
                  <button
                    type="button"
                    onClick={() => triggerSendTo(m.deviceId, m.deviceName)}
                    className="px-2.5 py-1 rounded-xl bg-slate-900 text-white dark:bg-white dark:text-black text-[11px] font-bold flex items-center gap-1"
                  >
                    <Send size={11} /> Send
                  </button>
                </div>
              ))
            )}
          </div>
        </div>
      ) : (
        <form onSubmit={handleJoinOrCreateRoom} className="w-full flex flex-col gap-2.5">
          <input
            value={roomInput}
            onChange={(e) => setRoomInput(e.target.value.toUpperCase())}
            placeholder="Room Code (e.g. TEAM1)"
            maxLength={10}
            className="w-full px-3.5 py-2.5 rounded-2xl glass-clear border border-slate-300 dark:border-white/20 text-xs font-mono uppercase tracking-widest outline-none"
          />
          <div className="flex items-center gap-2">
            <div className="relative flex-1">
              <Lock size={12} className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" />
              <input
                type="password"
                value={roomPasswordInput}
                onChange={(e) => setRoomPasswordInput(e.target.value)}
                placeholder="Password (Optional)"
                className="w-full pl-8 pr-3 py-2 rounded-2xl glass-clear border border-slate-300 dark:border-white/20 text-xs outline-none"
              />
            </div>
            <div className="flex items-center gap-1 px-2 py-1.5 rounded-2xl glass-clear border border-slate-300 dark:border-white/20">
              <Clock size={12} className="text-slate-400" />
              {(["15m", "1h", "24h"] as const).map((opt) => (
                <button
                  key={opt}
                  type="button"
                  onClick={() => setRoomExpiry(opt)}
                  className={`px-1.5 py-0.5 rounded-lg text-[10px] font-bold ${
                    roomExpiry === opt
                      ? "bg-slate-900 text-white dark:bg-white dark:text-black"
                      : "text-slate-500 dark:text-gray-400"
                  }`}
                >
                  {opt}
                </button>
              ))}
            </div>
          </div>
          <button
            type="submit"
            disabled={!roomInput.trim()}
            className="w-full py-3 rounded-2xl bg-slate-900 text-white dark:bg-white dark:text-black font-bold text-xs uppercase tracking-wider disabled:opacity-40"
          >
            Join / Create Room
          </button>
        </form>
      )}
    </div>
  );
}
