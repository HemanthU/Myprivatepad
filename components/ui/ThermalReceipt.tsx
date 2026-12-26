"use client";

import React from "react";
import { QRCodeSVG } from "qrcode.react";
import { CyclingDropLoader } from "./UiverseLoaders";

interface ThermalReceiptProps {
  title: string;
  subtitle: string;
  meta?: string;
  statusLabel?: string;
  statusValue?: string;
  qrValue: string;
  qrSize?: number;
  scanInstruction?: string;
  progress?: {
    percent: number;
    label: string;
  };
  showLoaderOverlay?: boolean;
  printKey?: number;
}

/** Shared thermal printer slot + white receipt with QR code and HEMU barcode art. */
const ThermalReceipt = React.memo(function ThermalReceipt({
  title,
  subtitle,
  meta,
  statusLabel,
  statusValue,
  qrValue,
  qrSize = 230,
  scanInstruction = "POINT CAMERA TO OPEN",
  progress,
  showLoaderOverlay = false,
  printKey = 0,
}: ThermalReceiptProps) {
  return (
    <div className="w-full flex flex-col items-center">
      {/* Black Printer Slot Bar */}
      <div className="w-full h-4 bg-black rounded-full border border-white/25 shadow-[inset_0_2px_6px_rgba(0,0,0,0.95)] relative z-20 mb-[-6px]" />

      {/* Full-Width White Thermal Receipt */}
      <div
        key={printKey}
        className="animate-receipt-print w-full bg-gradient-to-b from-[#ffffff] via-[#fafafa] to-[#f4f4f5] text-slate-900 rounded-t-sm receipt-sawtooth shadow-[0_25px_50px_rgba(0,0,0,0.55)] border-x border-t border-slate-200/90 pt-6 pb-12 px-6 sm:px-8 flex flex-col items-center relative z-10 font-mono"
      >
        {/* Receipt Header */}
        <div className="w-full text-center space-y-1 border-b border-dashed border-slate-300 pb-3">
          <p className="text-sm font-black tracking-widest uppercase text-slate-800">{title}</p>
          <p className="text-xs text-slate-600 font-bold truncate">{subtitle}</p>
          {meta && <p className="text-[11px] text-slate-400 truncate">{meta}</p>}
        </div>

        {/* Optional Status Row */}
        {statusLabel && statusValue && (
          <div className="w-full flex justify-between items-center py-2.5 text-[11px] font-semibold text-slate-600 border-b border-dashed border-slate-300">
            <span>{statusLabel}</span>
            <span className="px-2.5 py-0.5 rounded bg-slate-200 text-slate-800 uppercase font-bold text-[10px] tracking-wider">
              {statusValue}
            </span>
          </div>
        )}

        {/* Maxed QR Code Container + Alternating Uiverse Loader Overlay on Top of QR When Transferring */}
        <div className="relative p-4 bg-white rounded-2xl border border-slate-200/90 shadow-inner my-4 flex items-center justify-center">
          <QRCodeSVG
            value={qrValue}
            size={qrSize}
            bgColor="#ffffff"
            fgColor="#0f172a"
            level="Q"
            includeMargin={false}
          />
          {showLoaderOverlay && (
            <div className="absolute inset-0 rounded-2xl bg-white/85 backdrop-blur-sm flex flex-col items-center justify-center p-3">
              <CyclingDropLoader />
            </div>
          )}
        </div>

        {/* Optional Live Progress (for P2P Drop) */}
        {progress && (
          <div className="w-full space-y-1.5 mb-3">
            <div className="w-full bg-slate-200 rounded-full h-2 overflow-hidden">
              <div
                className="bg-slate-900 h-full rounded-full"
                style={{ width: `${Math.max(4, progress.percent)}%` }}
              />
            </div>
            <p className="text-[10px] text-center font-semibold text-slate-600 truncate">
              {progress.label}
            </p>
          </div>
        )}

        {/* Scan Instruction */}
        <div className="w-full text-center border-t border-dashed border-slate-300 pt-2.5">
          <p className="text-xs font-extrabold tracking-wider uppercase text-slate-800">
            {scanInstruction}
          </p>
          <p className="text-[10px] text-slate-400 mt-0.5">ENCRYPTED VIA WEBRTC</p>
        </div>

        {/* Vertical Barcode-Line Art Spelling H E M U */}
        <div className="flex flex-col items-center mt-3 w-full">
          <svg
            viewBox="0 0 212 34"
            className="w-60 h-9 opacity-85"
            role="img"
            aria-label="HEMU barcode art"
          >
            {/* Left Barcode Guard Lines */}
            <rect x="2" y="2" width="1.5" height="30" fill="#0f172a" />
            <rect x="5" y="2" width="1" height="30" fill="#0f172a" />
            <rect x="8" y="2" width="2.5" height="30" fill="#0f172a" />
            <rect x="13" y="2" width="1" height="30" fill="#0f172a" />

            {/* Letter H */}
            <rect x="20" y="2" width="3" height="30" fill="#0f172a" />
            <rect x="25" y="2" width="2" height="30" fill="#0f172a" />
            <rect x="29" y="14" width="2.5" height="6" fill="#0f172a" />
            <rect x="33.5" y="14" width="2.5" height="6" fill="#0f172a" />
            <rect x="38" y="14" width="2.5" height="6" fill="#0f172a" />
            <rect x="42.5" y="2" width="2" height="30" fill="#0f172a" />
            <rect x="46.5" y="2" width="3" height="30" fill="#0f172a" />

            {/* Spacer Bar */}
            <rect x="55" y="2" width="1" height="30" fill="#0f172a" opacity="0.25" />

            {/* Letter E */}
            <rect x="62" y="2" width="3" height="30" fill="#0f172a" />
            <rect x="67" y="2" width="2" height="30" fill="#0f172a" />
            {[71, 75.5, 80, 84.5, 89].map((xPos) => (
              <g key={`e-${xPos}`}>
                <rect x={xPos} y="2" width="2.5" height="6" fill="#0f172a" />
                <rect x={xPos} y="14" width="2.5" height="6" fill="#0f172a" />
                <rect x={xPos} y="26" width="2.5" height="6" fill="#0f172a" />
              </g>
            ))}

            {/* Spacer Bar */}
            <rect x="97" y="2" width="1" height="30" fill="#0f172a" opacity="0.25" />

            {/* Letter M */}
            <rect x="104" y="2" width="3" height="30" fill="#0f172a" />
            <rect x="109" y="2" width="2" height="30" fill="#0f172a" />
            <rect x="113" y="6" width="2.5" height="10" fill="#0f172a" />
            <rect x="117.5" y="11" width="2.5" height="12" fill="#0f172a" />
            <rect x="122" y="15" width="2.5" height="12" fill="#0f172a" />
            <rect x="126.5" y="11" width="2.5" height="12" fill="#0f172a" />
            <rect x="131" y="6" width="2.5" height="10" fill="#0f172a" />
            <rect x="135.5" y="2" width="2" height="30" fill="#0f172a" />
            <rect x="139.5" y="2" width="3" height="30" fill="#0f172a" />

            {/* Spacer Bar */}
            <rect x="148" y="2" width="1" height="30" fill="#0f172a" opacity="0.25" />

            {/* Letter U */}
            <rect x="155" y="2" width="3" height="30" fill="#0f172a" />
            <rect x="160" y="2" width="2" height="30" fill="#0f172a" />
            {[164, 168.5, 173, 177.5].map((xPos) => (
              <rect key={`u-${xPos}`} x={xPos} y="25" width="2.5" height="7" fill="#0f172a" />
            ))}
            <rect x="182" y="2" width="2" height="30" fill="#0f172a" />
            <rect x="186" y="2" width="3" height="30" fill="#0f172a" />

            {/* Right Barcode Guard Lines */}
            <rect x="195" y="2" width="1" height="30" fill="#0f172a" />
            <rect x="198" y="2" width="2.5" height="30" fill="#0f172a" />
            <rect x="203" y="2" width="1" height="30" fill="#0f172a" />
            <rect x="206" y="2" width="1.5" height="30" fill="#0f172a" />
          </svg>
        </div>
      </div>
    </div>
  );
});

export default ThermalReceipt;
