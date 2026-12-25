"use client";

import React, { useState, useEffect } from "react";
import { X, Copy, Check } from "lucide-react";
import { doc, setDoc, getDoc } from "firebase/firestore";
import { db } from "@/lib/firebase";
import ThermalReceipt from "./ThermalReceipt";

interface ShareModalProps {
  slug: string;
  isOpen: boolean;
  onClose: () => void;
}

export default function ShareModal({ slug, isOpen, onClose }: ShareModalProps) {
  const [copied, setCopied] = useState(false);
  const [sharingMode, setSharingMode] = useState<'private' | 'readonly' | 'edit'>('private');
  const [printKey, setPrintKey] = useState(0);

  useEffect(() => {
    if (isOpen) {
      setPrintKey((prev) => prev + 1);
      getDoc(doc(db, 'padSettings', slug)).then((snap) => {
        if (snap.exists() && snap.data().sharingMode) {
          setSharingMode(snap.data().sharingMode);
        }
      });
    }
  }, [isOpen, slug]);

  const handleModeChange = async (mode: 'private' | 'readonly' | 'edit') => {
    setSharingMode(mode);
    const snap = await getDoc(doc(db, 'padSettings', slug));
    await setDoc(
      doc(db, 'padSettings', slug),
      {
        ...(snap.exists() ? snap.data() : {}),
        sharingMode: mode,
        readOnly: mode === 'readonly'
      },
      { merge: true }
    );
  };

  if (!isOpen) return null;

  const shareUrl = typeof window !== "undefined" ? `${window.location.origin}/${slug}` : "";
  const now = new Date();
  const formattedDate = `${now.toLocaleDateString("en-US", { month: "short", day: "2-digit", year: "numeric" })} ${now.toLocaleTimeString("en-US", { hour: "2-digit", minute: "2-digit" })}`;

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(shareUrl);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch (e) {
      console.error(e);
    }
  };

  return (
    <div
      onClick={onClose}
      className="fixed inset-0 z-[100] flex items-center justify-center bg-black/75 backdrop-blur-xl p-4 animate-in fade-in duration-200 overflow-y-auto"
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="w-full max-w-md sm:max-w-lg flex flex-col items-center gap-3 relative animate-in zoom-in-95 duration-200 text-white my-auto"
      >
        {/* Row 1: Access Level Selector + Close Button */}
        <div className="w-full flex items-center gap-2">
          <div className="flex-1 flex rounded-2xl bg-white/10 backdrop-blur-md p-1 border border-white/15">
            {(['private', 'readonly', 'edit'] as const).map((mode) => (
              <button
                key={mode}
                onClick={() => handleModeChange(mode)}
                className={`flex-1 py-1.5 px-2 text-xs rounded-xl font-semibold transition-all ${
                  sharingMode === mode
                    ? 'bg-white text-black shadow-md'
                    : 'text-gray-300 hover:text-white'
                }`}
              >
                {mode.charAt(0).toUpperCase() + mode.slice(1)}
              </button>
            ))}
          </div>
          <button
            onClick={onClose}
            className="p-2 rounded-full bg-white/10 hover:bg-white/20 transition-colors text-gray-300 hover:text-white border border-white/15 shrink-0"
            title="Close (Esc)"
          >
            <X size={18} />
          </button>
        </div>

        {/* Row 2: Share Link Copy Bar */}
        <div className="w-full relative group">
          <input 
            readOnly 
            value={shareUrl} 
            className="w-full bg-white/10 backdrop-blur-md border border-white/20 rounded-2xl py-2.5 px-4 text-xs font-mono text-white outline-none pr-12 focus:border-white/40 transition-all"
          />
          <button 
            onClick={handleCopy}
            className="absolute right-1.5 top-1/2 -translate-y-1/2 p-1.5 rounded-xl bg-white text-black hover:bg-gray-200 transition-all font-bold shadow-md active:scale-95 flex items-center justify-center"
            title="Copy Pad URL"
          >
            {copied ? <Check size={14} className="text-emerald-600" /> : <Copy size={14} />}
          </button>
        </div>

        {/* Full-Width Max Thermal Receipt */}
        <ThermalReceipt
          title="*** PADX PASS ***"
          subtitle={`ID: #${slug}`}
          meta={formattedDate}
          statusLabel="ACCESS:"
          statusValue={sharingMode}
          qrValue={shareUrl}
          qrSize={230}
          scanInstruction="POINT CAMERA TO OPEN"
          printKey={printKey}
        />
      </div>
    </div>
  );
}
