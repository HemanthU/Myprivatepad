"use client";

import React, { useEffect, useRef, useState } from "react";

interface AntigravityParticlesProps {
  isDark?: boolean;
  onFallbackStatic?: () => void;
}

/** Connection-aware dynamic Antigravity glowing spheres canvas with static fallback. */
export default function AntigravityParticles({
  isDark = true,
  onFallbackStatic,
}: AntigravityParticlesProps) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const [enabled, setEnabled] = useState(true);

  useEffect(() => {
    if (typeof window === "undefined") return;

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
    const count = width < 640 ? 64 : 128;
    const cols = Math.ceil(Math.sqrt((count * width) / Math.max(1, height)));
    const rows = Math.ceil(count / cols);
    const cellW = width / cols;
    const cellH = height / rows;

    const particles = Array.from({ length: count }, (_, idx) => {
      const col = idx % cols;
      const row = Math.floor(idx / cols);
      return {
        x: (col + 0.15 + Math.random() * 0.7) * cellW,
        y: (row + 0.15 + Math.random() * 0.7) * cellH,
        vx: (Math.random() - 0.5) * 0.55,
        vy: (Math.random() - 0.5) * 0.55,
        r: Math.random() * 2.8 + 2.0,
      };
    });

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
      if (dt > 60) {
        slowFrames++;
        if (slowFrames > 25) {
          setEnabled(false);
          onFallbackStatic?.();
          return;
        }
      } else {
        slowFrames = Math.max(0, slowFrames - 1);
      }

      ctx.clearRect(0, 0, width, height);
      const lineBase = isDark ? "226, 232, 240" : "30, 41, 59";

      for (let i = 0; i < particles.length; i++) {
        const p = particles[i];
        const dxM = p.x - mouse.x;
        const dyM = p.y - mouse.y;
        const distM = Math.hypot(dxM, dyM);
        if (distM < 130 && distM > 0) {
          p.x += (dxM / distM) * 1.1;
          p.y += (dyM / distM) * 1.1;
        }

        p.x += p.vx;
        p.y += p.vy;
        if (p.x < 0 || p.x > width) p.vx *= -1;
        if (p.y < 0 || p.y > height) p.vy *= -1;

        // Soft 3D glowing sphere
        const grad = ctx.createRadialGradient(
          p.x - p.r * 0.3,
          p.y - p.r * 0.3,
          p.r * 0.1,
          p.x,
          p.y,
          p.r * 2.1
        );
        if (isDark) {
          grad.addColorStop(0, "rgba(255, 255, 255, 0.92)");
          grad.addColorStop(0.45, "rgba(186, 210, 255, 0.55)");
          grad.addColorStop(1, "rgba(148, 163, 184, 0)");
        } else {
          grad.addColorStop(0, "rgba(15, 23, 42, 0.65)");
          grad.addColorStop(0.45, "rgba(51, 65, 85, 0.32)");
          grad.addColorStop(1, "rgba(51, 65, 85, 0)");
        }

        ctx.beginPath();
        ctx.arc(p.x, p.y, p.r * 2.1, 0, Math.PI * 2);
        ctx.fillStyle = grad;
        ctx.fill();

        for (let j = i + 1; j < particles.length; j++) {
          const q = particles[j];
          const dist = Math.hypot(p.x - q.x, p.y - q.y);
          if (dist < 135) {
            const alpha = (1 - dist / 135) * (isDark ? 0.22 : 0.14);
            ctx.beginPath();
            ctx.moveTo(p.x, p.y);
            ctx.lineTo(q.x, q.y);
            ctx.strokeStyle = `rgba(${lineBase}, ${alpha.toFixed(3)})`;
            ctx.lineWidth = 0.85;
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
