"use client";

import React, { useEffect, useState } from "react";
import { getFileCategory, formatSize, triggerBrowserDownload } from "@/lib/fileUtils";
import { AudioPreviewPlayer, VideoPreviewPlayer } from "./MediaPreviewPlayer";
import { X, Download } from "lucide-react";

interface DropPreviewModalProps {
  isOpen: boolean;
  onClose: () => void;
  url: string | null;
  fileName: string;
  fileType: string;
  fileSize: number;
}

export default function DropPreviewModal({
  isOpen,
  onClose,
  url,
  fileName,
  fileType,
  fileSize,
}: DropPreviewModalProps) {
  const [textContent, setTextContent] = useState<string | null>(null);
  const category = getFileCategory(fileType, fileName);

  useEffect(() => {
    if (!isOpen || !url || category !== "text") {
      setTextContent(null);
      return;
    }
    fetch(url)
      .then((r) => r.text())
      .then((txt) => setTextContent(txt))
      .catch(() => setTextContent("Unable to preview text content."));
  }, [isOpen, url, category]);

  if (!isOpen || !url) return null;

  return (
    <div
      onClick={onClose}
      className="fixed inset-0 z-[145] bg-black/85 backdrop-blur-xl flex flex-col items-center justify-center p-0 sm:p-6 animate-in fade-in duration-150"
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="w-full max-w-4xl h-full sm:max-h-[88vh] glass-frosted border border-white/15 sm:rounded-3xl shadow-2xl flex flex-col overflow-hidden"
      >
        <div className="p-4 border-b border-white/10 flex items-center justify-between gap-3 text-white">
          <div className="min-w-0">
            <h3 className="text-sm font-bold truncate">{fileName}</h3>
            <p className="text-[11px] font-mono text-gray-400">
              {formatSize(fileSize)} • {fileType || "file"}
            </p>
          </div>
          <div className="flex items-center gap-2 shrink-0">
            <button
              onClick={() => triggerBrowserDownload(url, fileName)}
              className="px-3.5 py-1.5 rounded-xl bg-white text-black font-bold text-xs flex items-center gap-1.5 hover:bg-gray-200"
            >
              <Download size={13} /> Save
            </button>
            <button
              onClick={onClose}
              className="p-1.5 rounded-full bg-white/10 hover:bg-white/20 text-gray-300 hover:text-white"
            >
              <X size={16} />
            </button>
          </div>
        </div>

        <div className="flex-1 w-full overflow-auto flex items-center justify-center bg-black/60 p-4">
          {category === "image" ? (
            <img src={url} alt={fileName} className="max-w-full max-h-full object-contain rounded-xl" />
          ) : category === "audio" ? (
            <AudioPreviewPlayer src={url} fileName={fileName} subtitle={formatSize(fileSize)} />
          ) : category === "video" ? (
            <VideoPreviewPlayer src={url} />
          ) : category === "pdf" ? (
            <iframe src={`${url}#view=FitH`} className="w-full h-full min-h-[70vh] rounded-xl bg-white border-none" />
          ) : category === "text" ? (
            <pre className="w-full h-full p-4 rounded-xl bg-black/50 text-gray-200 font-mono text-xs overflow-auto whitespace-pre-wrap">
              {textContent ?? "Loading text..."}
            </pre>
          ) : (
            <div className="text-center text-gray-300 space-y-3 p-6">
              <p className="text-sm font-semibold">Preview not supported for this file format.</p>
              <button
                onClick={() => triggerBrowserDownload(url, fileName)}
                className="px-5 py-2.5 rounded-xl bg-white text-black font-bold text-xs inline-flex items-center gap-1.5"
              >
                <Download size={14} /> Download File
              </button>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
