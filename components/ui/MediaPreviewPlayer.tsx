"use client";

import { useEffect, useRef, useState } from "react";
import {
  Play,
  Pause,
  Volume2,
  VolumeX,
  Repeat,
  RotateCcw,
  RotateCw,
  Music,
  PictureInPicture2,
  Maximize,
} from "lucide-react";

function formatMediaTime(sec: number): string {
  if (!isFinite(sec) || sec < 0) return "0:00";
  const m = Math.floor(sec / 60);
  const s = Math.floor(sec % 60);
  return `${m}:${s.toString().padStart(2, "0")}`;
}

const SPEEDS = [0.5, 1, 1.25, 1.5, 2];

export function AudioPreviewPlayer({
  src,
  fileName,
  subtitle,
}: {
  src: string;
  fileName: string;
  subtitle: string;
}) {
  const audioRef = useRef<HTMLAudioElement>(null);
  const [playing, setPlaying] = useState(false);
  const [currentTime, setCurrentTime] = useState(0);
  const [duration, setDuration] = useState(0);
  const [muted, setMuted] = useState(false);
  const [volume, setVolume] = useState(1);
  const [loop, setLoop] = useState(false);
  const [speedIdx, setSpeedIdx] = useState(1);

  useEffect(() => {
    const el = audioRef.current;
    if (!el) return;
    el.playbackRate = SPEEDS[speedIdx];
  }, [speedIdx]);

  useEffect(() => {
    const el = audioRef.current;
    if (!el) return;
    el.loop = loop;
  }, [loop]);

  const togglePlay = () => {
    const el = audioRef.current;
    if (!el) return;
    if (el.paused) el.play().catch(() => {});
    else el.pause();
  };

  const seekBy = (delta: number) => {
    const el = audioRef.current;
    if (!el) return;
    el.currentTime = Math.max(0, Math.min(el.duration || 0, el.currentTime + delta));
  };

  const pct = duration > 0 ? Math.min(100, (currentTime / duration) * 100) : 0;

  return (
    <div className="w-full max-w-md glass-frosted rounded-3xl p-6 sm:p-8 flex flex-col items-center gap-5 shadow-2xl">
      <audio
        ref={audioRef}
        src={src}
        autoPlay
        onPlay={() => setPlaying(true)}
        onPause={() => setPlaying(false)}
        onEnded={() => setPlaying(false)}
        onTimeUpdate={(e) => setCurrentTime(e.currentTarget.currentTime)}
        onLoadedMetadata={(e) => setDuration(e.currentTarget.duration)}
      />

      {/* Animated Equalizer Badge */}
      <div className="w-24 h-24 rounded-3xl glass-clear flex flex-col items-center justify-center gap-2 shadow-inner relative">
        <Music size={34} className="text-foreground" />
        <div className="flex items-end gap-1 h-3">
          {[0.4, 0.9, 0.6, 1, 0.5].map((h, i) => (
            <span
              key={i}
              className={`w-1 rounded-full bg-foreground/80 transition-all ${
                playing ? "animate-pulse" : "opacity-30"
              }`}
              style={{
                height: playing ? `${Math.round(h * 12)}px` : "4px",
                animationDelay: `${i * 120}ms`,
              }}
            />
          ))}
        </div>
      </div>

      {/* Track Info */}
      <div className="text-center w-full">
        <p className="font-bold text-base text-foreground truncate">{fileName}</p>
        <p className="text-xs font-mono text-slate-500 dark:text-gray-400 mt-1">{subtitle}</p>
      </div>

      {/* Seekbar */}
      <div className="w-full space-y-1.5">
        <input
          type="range"
          min={0}
          max={duration || 100}
          step={0.1}
          value={currentTime}
          onChange={(e) => {
            const val = Number(e.target.value);
            if (audioRef.current) audioRef.current.currentTime = val;
            setCurrentTime(val);
          }}
          className="w-full accent-slate-900 dark:accent-white cursor-pointer h-1.5 rounded-full"
          style={{
            background: `linear-gradient(to right, currentColor ${pct}%, rgba(148,163,184,0.25) ${pct}%)`,
          }}
        />
        <div className="flex justify-between text-[11px] font-mono text-slate-500 dark:text-gray-400">
          <span>{formatMediaTime(currentTime)}</span>
          <span>{formatMediaTime(duration)}</span>
        </div>
      </div>

      {/* Primary Controls */}
      <div className="flex items-center justify-center gap-3">
        <button
          onClick={() => setLoop(!loop)}
          className={`p-2 rounded-xl glass-clear transition-all ${
            loop ? "text-foreground ring-1 ring-foreground/40" : "text-slate-500 dark:text-gray-400"
          }`}
          title="Loop"
        >
          <Repeat size={15} />
        </button>

        <button
          onClick={() => seekBy(-10)}
          className="p-2 rounded-xl glass-clear text-foreground/80 hover:text-foreground transition-all"
          title="Back 10s"
        >
          <RotateCcw size={16} />
        </button>

        <button
          onClick={togglePlay}
          className="w-12 h-12 rounded-2xl bg-slate-900 text-white dark:bg-white dark:text-black flex items-center justify-center shadow-lg hover:opacity-90 transition-all"
          title={playing ? "Pause" : "Play"}
        >
          {playing ? <Pause size={20} /> : <Play size={20} className="ml-0.5" />}
        </button>

        <button
          onClick={() => seekBy(10)}
          className="p-2 rounded-xl glass-clear text-foreground/80 hover:text-foreground transition-all"
          title="Forward 10s"
        >
          <RotateCw size={16} />
        </button>

        <button
          onClick={() => setSpeedIdx((i) => (i + 1) % SPEEDS.length)}
          className="px-2.5 py-1.5 rounded-xl glass-clear text-xs font-mono font-bold text-foreground min-w-[44px]"
          title="Playback Speed"
        >
          {SPEEDS[speedIdx]}x
        </button>
      </div>

      {/* Volume */}
      <div className="w-full flex items-center gap-2.5 pt-1">
        <button
          onClick={() => {
            if (!audioRef.current) return;
            const next = !muted;
            audioRef.current.muted = next;
            setMuted(next);
          }}
          className="text-slate-500 dark:text-gray-400 hover:text-foreground"
          title={muted ? "Unmute" : "Mute"}
        >
          {muted || volume === 0 ? <VolumeX size={15} /> : <Volume2 size={15} />}
        </button>
        <input
          type="range"
          min={0}
          max={1}
          step={0.05}
          value={muted ? 0 : volume}
          onChange={(e) => {
            const v = Number(e.target.value);
            setVolume(v);
            setMuted(v === 0);
            if (audioRef.current) {
              audioRef.current.volume = v;
              audioRef.current.muted = v === 0;
            }
          }}
          className="flex-1 accent-slate-900 dark:accent-white cursor-pointer h-1"
        />
      </div>
    </div>
  );
}

export function VideoPreviewPlayer({
  src,
  maxHeight = "calc(92vh - 170px)",
}: {
  src: string;
  maxHeight?: string;
}) {
  const videoRef = useRef<HTMLVideoElement>(null);
  const [speedIdx, setSpeedIdx] = useState(1);
  const [loop, setLoop] = useState(false);

  useEffect(() => {
    if (videoRef.current) videoRef.current.playbackRate = SPEEDS[speedIdx];
  }, [speedIdx]);

  useEffect(() => {
    if (videoRef.current) videoRef.current.loop = loop;
  }, [loop]);

  const handlePiP = async () => {
    try {
      if (document.pictureInPictureElement) {
        await document.exitPictureInPicture();
      } else if (videoRef.current && videoRef.current.requestPictureInPicture) {
        await videoRef.current.requestPictureInPicture();
      }
    } catch {}
  };

  const handleFullscreen = () => {
    videoRef.current?.requestFullscreen?.().catch(() => {});
  };

  return (
    <div className="w-full h-full flex flex-col items-center justify-center p-3 sm:p-5 gap-3">
      <div className="glass-frosted rounded-2xl p-1.5 sm:p-2 shadow-2xl max-w-full flex items-center justify-center">
        <video
          ref={videoRef}
          controls
          autoPlay
          playsInline
          preload="metadata"
          src={src}
          className="max-w-full rounded-xl bg-black"
          style={{ maxHeight }}
        />
      </div>

      {/* Extra Cinema Controls */}
      <div className="flex flex-wrap items-center justify-center gap-2 glass-frosted px-3.5 py-1.5 rounded-2xl text-xs font-semibold">
        <button
          onClick={() => setSpeedIdx((i) => (i + 1) % SPEEDS.length)}
          className="px-2.5 py-1 rounded-xl glass-clear font-mono text-foreground hover:opacity-80"
          title="Cycle Playback Speed"
        >
          Speed: {SPEEDS[speedIdx]}x
        </button>
        <button
          onClick={() => setLoop(!loop)}
          className={`px-2.5 py-1 rounded-xl glass-clear flex items-center gap-1.5 ${
            loop ? "text-foreground ring-1 ring-foreground/40" : "text-slate-500 dark:text-gray-400"
          }`}
          title="Toggle Loop"
        >
          <Repeat size={13} /> Loop
        </button>
        <button
          onClick={handlePiP}
          className="px-2.5 py-1 rounded-xl glass-clear flex items-center gap-1.5 text-foreground/80 hover:text-foreground"
          title="Picture-in-Picture"
        >
          <PictureInPicture2 size={13} /> PiP
        </button>
        <button
          onClick={handleFullscreen}
          className="px-2.5 py-1 rounded-xl glass-clear flex items-center gap-1.5 text-foreground/80 hover:text-foreground"
          title="Fullscreen"
        >
          <Maximize size={13} /> Fullscreen
        </button>
      </div>
    </div>
  );
}
