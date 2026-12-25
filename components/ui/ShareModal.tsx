"use client";

import React, { useState, useEffect } from "react";
import { QRCodeSVG } from "qrcode.react";
import { X, Copy, Check, Share2, Printer, Sparkles } from "lucide-react";
import { doc, setDoc, getDoc } from "firebase/firestore";
import { db } from "@/lib/firebase";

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
        className="w-full max-w-md sm:max-w-lg flex flex-col items-center gap-5 relative animate-in zoom-in-95 duration-200 text-white my-auto"
      >
        <button
          onClick={onClose}
          className="self-end p-2 rounded-full bg-white/10 hover:bg-white/20 transition-colors text-gray-300 hover:text-white border border-white/15"
          title="Close (Esc)"
        >
          <X size={18} />
        </button>

        {/* Access Level Selector (Top) */}
        <div className="w-full flex flex-col gap-1.5">
          <div className="flex rounded-2xl bg-white/10 backdrop-blur-md p-1 border border-white/15">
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
        </div>

        {/* Share Link Copy Bar (Top) */}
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

        {/* Black Printer Slot Bar + White Receipt */}
        <div className="w-full flex flex-col items-center pt-1">
          <div className="w-72 sm:w-88 h-4 bg-black rounded-full border border-white/25 shadow-[inset_0_2px_6px_rgba(0,0,0,0.95)] relative z-20 mb-[-6px]" />

          <div
            key={printKey}
            className="animate-receipt-print w-72 sm:w-88 bg-gradient-to-b from-[#ffffff] via-[#fafafa] to-[#f4f4f5] text-slate-900 rounded-t-sm receipt-sawtooth shadow-[0_25px_50px_rgba(0,0,0,0.55)] border-x border-t border-slate-200/90 pt-5 pb-8 px-6 flex flex-col items-center relative z-10 font-mono"
          >
            {/* Receipt Header Text */}
            <div className="w-full text-center space-y-1 border-b border-dashed border-slate-300 pb-2.5">
              <p className="text-xs font-black tracking-widest uppercase text-slate-800">*** PADX PASS ***</p>
              <p className="text-[11px] text-slate-500 truncate">ID: #{slug}</p>
              <p className="text-[10px] text-slate-400">{formattedDate}</p>
            </div>

            {/* Status Row */}
            <div className="w-full flex justify-between items-center py-2 text-[10px] font-semibold text-slate-600 border-b border-dashed border-slate-300">
              <span>ACCESS:</span>
              <span className="px-2 py-0.5 rounded bg-slate-200 text-slate-800 uppercase font-bold text-[9px]">
                {sharingMode}
              </span>
            </div>

            {/* QR Code Container */}
            <div className="p-3.5 bg-white rounded-2xl border border-slate-200/90 shadow-inner my-3 flex items-center justify-center">
              <QRCodeSVG 
                value={shareUrl} 
                size={180} 
                bgColor={"#ffffff"} 
                fgColor={"#0f172a"} 
                level={"Q"} 
                includeMargin={false}
              />
            </div>

            {/* Scan Instruction */}
            <div className="w-full text-center border-t border-dashed border-slate-300 pt-2">
              <p className="text-[11px] font-extrabold tracking-wider uppercase text-slate-800">POINT CAMERA TO OPEN</p>
              <p className="text-[9px] text-slate-400 mt-0.5">ENCRYPTED VIA WEBRTC</p>
            </div>

            {/* Code-39 Barcode Encoding *HEMU* */}
            <div className="flex flex-col items-center mt-2.5">
              <div className="flex items-stretch justify-center h-7 opacity-80" aria-label="Barcode HEMU">
                {[
                  // * H E M U * (Code-39: 1=wide, 0=narrow; even idx = bar, odd idx = space)
                  "010010100",
                  "100011000",
                  "100010100",
                  "101000010",
                  "110000001",
                  "010010100",
                ].map((pattern, cIdx) => (
                  <div key={cIdx} className="flex items-stretch mr-[1.5px] last:mr-0">
                    {pattern.split("").map((bit, bIdx) => {
                      const isBar = bIdx % 2 === 0;
                      const width = bit === "1" ? 3 : 1;
                      return (
                        <div
                          key={bIdx}
                          className={isBar ? "bg-slate-900 h-full" : "bg-transparent h-full"}
                          style={{ width: `${width}px` }}
                        />
                      );
                    })}
                  </div>
                ))}
              </div>
              <p className="text-[9px] font-bold tracking-[0.45em] text-slate-600 mt-1 pl-[0.45em]">HEMU</p>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
