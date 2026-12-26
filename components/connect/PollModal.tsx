"use client";

import React, { useState } from "react";
import { BarChart2, Plus, Trash2, X } from "lucide-react";

interface PollModalProps {
  open: boolean;
  onClose: () => void;
  onSubmit: (question: string, options: string[]) => void;
}

export default function PollModal({ open, onClose, onSubmit }: PollModalProps) {
  const [question, setQuestion] = useState("");
  const [options, setOptions] = useState(["", ""]);

  if (!open) return null;

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const q = question.trim();
    const valid = options.map((o) => o.trim()).filter(Boolean);
    if (!q || valid.length < 2) return;
    onSubmit(q, valid);
    setQuestion("");
    setOptions(["", ""]);
    onClose();
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/60 backdrop-blur-sm"
      onClick={onClose}
    >
      <form
        onSubmit={handleSubmit}
        onClick={(e) => e.stopPropagation()}
        className="w-full max-w-sm rounded-3xl bg-white/92 dark:bg-zinc-900/92 backdrop-blur-2xl border border-slate-900/12 dark:border-white/15 shadow-2xl p-5 space-y-4"
      >
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2">
            <BarChart2 size={16} className="text-emerald-500" />
            <h3 className="text-sm font-extrabold">Create Poll</h3>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 rounded-full glass-clear border border-white/15"
          >
            <X size={14} />
          </button>
        </div>

        <input
          value={question}
          onChange={(e) => setQuestion(e.target.value)}
          placeholder="Ask a question..."
          className="w-full px-3.5 py-2.5 rounded-2xl glass-clear border border-slate-300/70 dark:border-white/20 text-xs outline-none"
          required
        />

        <div className="space-y-2 max-h-48 overflow-y-auto">
          {options.map((opt, idx) => (
            <div key={idx} className="flex items-center gap-1.5">
              <input
                value={opt}
                onChange={(e) => {
                  const next = [...options];
                  next[idx] = e.target.value;
                  setOptions(next);
                }}
                placeholder={`Option ${idx + 1}`}
                className="flex-1 px-3 py-2 rounded-xl glass-clear border border-slate-300/60 dark:border-white/15 text-xs outline-none"
                required={idx < 2}
              />
              {options.length > 2 && (
                <button
                  type="button"
                  onClick={() => setOptions(options.filter((_, i) => i !== idx))}
                  className="p-2 rounded-xl text-red-400 hover:bg-red-500/10"
                >
                  <Trash2 size={13} />
                </button>
              )}
            </div>
          ))}
        </div>

        {options.length < 6 && (
          <button
            type="button"
            onClick={() => setOptions([...options, ""])}
            className="text-xs font-bold text-emerald-500 flex items-center gap-1"
          >
            <Plus size={13} /> Add Option
          </button>
        )}

        <button
          type="submit"
          className="w-full py-2.5 rounded-2xl bg-emerald-500 hover:bg-emerald-600 text-white text-xs font-extrabold transition"
        >
          Send Poll
        </button>
      </form>
    </div>
  );
}
