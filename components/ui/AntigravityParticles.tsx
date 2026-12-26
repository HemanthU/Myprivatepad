"use client";

import React, { useEffect, useRef, useState } from "react";

interface AntigravityParticlesProps {
  isDark?: boolean;
  onFallbackStatic?: () => void;
}

/** Connection-aware dynamic Antigravity-style particle canvas with automatic static fallback. */
export default function AntigravityParticles({
  isDark = true,
  onFallbackStatic,
}: AntigravityParticlesProps) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const [enabled, setEnabled] = useState(true);

  useEffect(() => {
    if (typeof window === "undefined") return;

    // Respect reduced motion & slow connections (2G/3G/Save-Data) -> fallback to static wallpaper
    const reducedMotion = window.matchMedia?.("(prefers-reduced-motion: reduce)")?.matches;
    const conn = (navigator as any).connection || (navigator as any).mozConnection || (navigator as any).webkitConnection;
    const slowConnection =
      conn &&
      (conn.saveData === true || ["slow-2g", "2g", "3g"].includes(String(conn.effectiveType || "").toLowerCase()));

    if (reducedMotion || slowConnection) {
      setEnabled(false);
      onFallbackStatic?.();
      return;
    }

    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;

    let rafId = 0;
    let width = (canvas.width = window.innerWidth);
    let height = (canvas.height = window.innerHeight);
    const count = width < 640 ? 28 : 52;

    const particles = Array.from({ length: count }, () => ({
      x: Math.random() * width,
      y: Math.random() * height,
      vx: (Math.random() - 0.5) * 0.45,
      vy: (Math.random() - 0.5) * 0.45,
      r: Math.random() * 1.6 + 0.8,
    }));

    const mouse = { x: -9999, y: -9999 };
    const onMove = (e: MouseEvent) => {
      mouse.x = e.clientX;
      mouse.y = e.clientY;
    };
    const onResize = () => {
      width = canvas.width = window.innerWidth;
      height = canvas.height = window.innerHeight;
    };

    window.addEventListener("mousemove", onMove, { passive: true });
    window.addEventListener("resize", onResize);

    let slowFrames = 0;
    let lastTime = performance.now();

    const draw = (now: number) => {
      if (document.hidden) {
        lastTime = now;
        rafId = requestAnimationFrame(draw);
        return;
      }

      const dt = now - lastTime;
      lastTime = now;
      if (dt > 55) {
        slowFrames++;
        if (slowFrames > 20) {
          setEnabled(false);
          onFallbackStatic?.();
          return;
        }
      } else {
        slowFrames = Math.max(0, slowFrames - 1);
      }

      ctx.clearRect(0, 0, width, height);
      const dotColor = isDark ? "rgba(226, 232, 240, 0.45)" : "rgba(15, 23, 42, 0.28)";
      const lineBase = isDark ? "226, 232, 240" : "15, 23, 42";

      for (let i = 0; i < particles.length; i++) {
        const p = particles[i];
        const dxM = p.x - mouse.x;
        const dyM = p.y - mouse.y;
        const distM = Math.hypot(dxM, dyM);
        if (distM < 110 && distM > 0) {
          p.x += (dxM / distM) * 0.9;
          p.y += (dyM / distM) * 0.9;
        }

        p.x += p.vx;
        p.y += p.vy;
        if (p.x < 0 || p.x > width) p.vx *= -1;
        if (p.y < 0 || p.y > height) p.vy *= -1;

        ctx.beginPath();
        ctx.arc(p.x, p.y, p.r, 0, Math.PI * 2);
        ctx.fillStyle = dotColor;
        ctx.fill();

        for (let j = i + 1; j < particles.length; j++) {
          const q = particles[j];
          const dist = Math.hypot(p.x - q.x, p.y - q.y);
          if (dist < 130) {
            const alpha = (1 - dist / 130) * (isDark ? 0.14 : 0.1);
            ctx.beginPath();
            ctx.moveTo(p.x, p.y);
            ctx.lineTo(q.x, q.y);
            ctx.strokeStyle = `rgba(${lineBase}, ${alpha.toFixed(3)})`;
            ctx.lineWidth = 0.8;
            ctx.stroke();
          }
        }
      }

      rafId = requestAnimationFrame(draw);
    };

    rafId = requestAnimationFrame(draw);

    return () => {
      cancelAnimationFrame(rafId);
      window.removeEventListener("mousemove", onMove);
      window.removeEventListener("resize", onResize);
    };
  }, [isDark, onFallbackStatic]);

  if (!enabled) return null;

  return (
    <canvas
      ref={canvasRef}
      className="fixed inset-0 z-0 pointer-events-none w-full h-full"
      aria-hidden="true"
    />
  );
}
