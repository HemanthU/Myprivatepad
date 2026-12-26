"use client";

import React, { useEffect, useState } from "react";

/*
 * From Uiverse.io by Nawsome - https://uiverse.io/Nawsome/spicy-wolverine-85
 * MIT License, Copyright (c) Nawsome
 */
export function BarsBallLoader() {
  return (
    <div className="uiverse-bars-loader" aria-label="Loading bars animation">
      <div className="uiverse-bars-bar" />
      <div className="uiverse-bars-bar" />
      <div className="uiverse-bars-bar" />
      <div className="uiverse-bars-bar" />
      <div className="uiverse-bars-bar" />
      <div className="uiverse-bars-ball" />
    </div>
  );
}

/*
 * From Uiverse.io by Nawsome - https://uiverse.io/Nawsome/wet-mayfly-23
 * MIT License, Copyright (c) Nawsome
 */
export function HamsterWheelLoader() {
  return (
    <div
      aria-label="Orange and tan hamster running in a metal wheel"
      role="img"
      className="uiverse-hamster-wheel"
    >
      <div className="uiverse-hamster-ring" />
      <div className="uiverse-hamster">
        <div className="uiverse-hamster-body">
          <div className="uiverse-hamster-head">
            <div className="uiverse-hamster-ear" />
            <div className="uiverse-hamster-eye" />
            <div className="uiverse-hamster-nose" />
          </div>
          <div className="uiverse-hamster-limb uiverse-hamster-limb--fr" />
          <div className="uiverse-hamster-limb uiverse-hamster-limb--fl" />
          <div className="uiverse-hamster-limb uiverse-hamster-limb--br" />
          <div className="uiverse-hamster-limb uiverse-hamster-limb--bl" />
          <div className="uiverse-hamster-tail" />
        </div>
      </div>
      <div className="uiverse-hamster-spoke" />
    </div>
  );
}

/*
 * From Uiverse.io by Shoh2008 - https://uiverse.io/Shoh2008/cold-walrus-85
 * MIT License, Copyright (c) Shoh2008 (c0der)
 */
export function RollingRockLoader() {
  return <div className="uiverse-rock-loader" aria-label="Rolling cube loader" />;
}

/** Alternates smoothly between the 3 Uiverse loaders every 4.5s during longer transfers. */
export function CyclingDropLoader() {
  const [index, setIndex] = useState(0);

  useEffect(() => {
    const timer = setInterval(() => {
      setIndex((prev) => (prev + 1) % 3);
    }, 4500);
    return () => clearInterval(timer);
  }, []);

  return (
    <div className="flex items-center justify-center w-full h-full">
      {index === 0 && (
        <div className="scale-90">
          <BarsBallLoader />
        </div>
      )}
      {index === 1 && (
        <div className="scale-[0.65]">
          <HamsterWheelLoader />
        </div>
      )}
      {index === 2 && (
        <div className="scale-95">
          <RollingRockLoader />
        </div>
      )}
    </div>
  );
}
